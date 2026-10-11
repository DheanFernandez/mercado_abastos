import request from 'supertest';
import {
  AUDIT_RECORDER,
  type DatosEntradaAuditoria,
} from '../src/modules/audit/application/audit-recorder.port.js';
import { AuditLogRepository } from '../src/modules/audit/infrastructure/audit-log.repository.js';
import { CONTRASENA, crearUsuario, emailUnico, sesionDe } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { testEnv } from './setup/test-env.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const API = '/api/v1';

interface FilaAuditoria {
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  occurred_at: string;
  entity_type: string;
  entity_id: string;
  ip: string | null;
  result: string;
  request_id: string | null;
  details: Record<string, unknown>;
}

async function auditoriaDe(t: AppPrueba, requestId: string): Promise<FilaAuditoria[]> {
  return t.sql<FilaAuditoria[]>`
    select actor_id, actor_role, action, occurred_at, entity_type, entity_id, host(ip) as ip,
           result, request_id, details
    from audit_log where request_id = ${requestId} order by id`;
}

describe('auditoría de acciones críticas (H3)', () => {
  let t: AppPrueba;

  beforeAll(async () => {
    t = await crearAppPrueba({ capturarLogs: true });
    await t.limpiar();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-035 SC-004 REGISTRO, LOGIN_OK, LOGIN_FALLIDO y ACCESO_DENEGADO tienen actor, actor_role, acción, occurred_at, entity_type, entity_id, ip, result y request_id', async () => {
    const ip = ipAleatoria();
    const email = emailUnico('auditoria');
    const datos = { name: 'Ana Quispe', email, phone: '987654321', password: 'clave-segura-1' };

    const registro = await request(t.http)
      .post(`${API}/auth/register`)
      .set(desdeIp(ip))
      .send(datos)
      .expect(201);
    const fallo = await request(t.http)
      .post(`${API}/auth/login`)
      .set(desdeIp(ip))
      .send({ email, password: 'incorrecta' })
      .expect(401);
    const ok = await request(t.http)
      .post(`${API}/auth/login`)
      .set(desdeIp(ip))
      .send({ email, password: datos.password })
      .expect(200);
    const denegado = await request(t.http)
      .get(`${API}/users`)
      .set(desdeIp(ip))
      .set('Authorization', `Bearer ${ok.body.accessToken}`)
      .expect(403);

    const id = registro.body.user.id as string;
    const esperado = [
      [registro, 'REGISTRO', 'USUARIO', id, 'OK'],
      [fallo, 'LOGIN_FALLIDO', 'EMAIL', email, 'RECHAZADO'],
      [ok, 'LOGIN_OK', 'USUARIO', id, 'OK'],
      [denegado, 'ACCESO_DENEGADO', 'RUTA', `${API}/users`, 'RECHAZADO'],
    ] as const;
    for (const [respuesta, accion, tipo, entidad, resultado] of esperado) {
      const requestId = respuesta.headers['x-request-id'] as string;
      const filas = await auditoriaDe(t, requestId);
      expect(filas, accion).toHaveLength(1);
      const fila = filas[0]!;
      expect(fila, accion).toMatchObject({
        actor_id: id,
        actor_role: 'CLIENTE',
        action: accion,
        entity_type: tipo,
        entity_id: entidad,
        ip,
        result: resultado,
        request_id: requestId,
      });
      expect(Math.abs(new Date(fila.occurred_at).getTime() - Date.now())).toBeLessThan(60_000);
    }
  });

  it('H3-2 un login fallido con email no registrado guarda el email y la IP sin actor', async () => {
    const ip = ipAleatoria();
    const email = emailUnico('nadie');
    const respuesta = await request(t.http)
      .post(`${API}/auth/login`)
      .set(desdeIp(ip))
      .send({ email: email.toUpperCase(), password: 'lo-que-sea' })
      .expect(401);

    const [fila] = await auditoriaDe(t, respuesta.headers['x-request-id'] as string);
    expect(fila).toMatchObject({
      actor_id: null,
      actor_role: null,
      action: 'LOGIN_FALLIDO',
      entity_type: 'EMAIL',
      entity_id: email,
      ip,
      result: 'RECHAZADO',
      details: { causa: 'CREDENCIALES' },
    });
  });

  it('R3 con x-origin-secret válido se guarda x-real-ip; sin él se ignora', async () => {
    const usuario = await crearUsuario(t);
    const conSecreto = await request(t.http)
      .post(`${API}/auth/login`)
      .set({ 'x-origin-secret': testEnv.ORIGIN_SECRET, 'x-real-ip': '203.0.113.7' })
      .send({ email: usuario.email, password: 'incorrecta' })
      .expect(401);
    // Simula el proxy de Render: el atacante envía x-real-ip y x-forwarded-for falsos y Render
    // añade al final de x-forwarded-for la IP real de la conexión (198.51.100.20). Con
    // trust proxy = 1 la API debe quedarse con esa última, nunca con lo que puso el cliente.
    const sinSecreto = await request(t.http)
      .post(`${API}/auth/login`)
      .set({ 'x-real-ip': '203.0.113.8', 'x-forwarded-for': '203.0.113.9, 198.51.100.20' })
      .send({ email: usuario.email, password: 'incorrecta' })
      .expect(401);
    const secretoFalso = await request(t.http)
      .post(`${API}/auth/login`)
      .set({
        'x-origin-secret': 'no-es-el-secreto',
        'x-real-ip': '203.0.113.10',
        'x-forwarded-for': '198.51.100.20',
      })
      .send({ email: usuario.email, password: 'incorrecta' })
      .expect(401);
    // Sin proxy delante, la IP es la de la conexión.
    const directa = await request(t.http)
      .post(`${API}/auth/login`)
      .set({ 'x-real-ip': '203.0.113.11' })
      .send({ email: usuario.email, password: 'incorrecta' })
      .expect(401);

    const ipDe = async (respuesta: { headers: Record<string, unknown> }) =>
      (await auditoriaDe(t, respuesta.headers['x-request-id'] as string))[0]!.ip;
    expect(await ipDe(conSecreto)).toBe('203.0.113.7');
    expect(await ipDe(sinSecreto)).toBe('198.51.100.20');
    expect(await ipDe(secretoFalso)).toBe('198.51.100.20');
    expect(await ipDe(directa)).toBe('127.0.0.1');
  });

  it('FR-037 SC-008 ni audit_log ni los logs capturados contienen las contraseñas, refresh tokens ni cabeceras Authorization usadas en la prueba', async () => {
    const contrasena = 'Contraseña-SC008-única-✓';
    const email = emailUnico('secretos');
    const registro = await request(t.http)
      .post(`${API}/auth/register`)
      .set(desdeIp(ipAleatoria()))
      .send({ name: 'Ana Quispe', email, phone: '987654321', password: contrasena })
      .expect(201);
    const accessToken = registro.body.accessToken as string;
    const cookie = (registro.headers['set-cookie'] as unknown as string[])[0]!;
    const refreshToken = /mr_rt=([^;]+)/.exec(cookie)![1]!;

    await request(t.http)
      .post(`${API}/auth/login`)
      .set(desdeIp(ipAleatoria()))
      .send({ email, password: `${contrasena}-mal` })
      .expect(401);
    await request(t.http)
      .get(`${API}/users?token=${refreshToken}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Cookie', `__Secure-mr_rt=${refreshToken}`)
      .expect(403);
    await request(t.http)
      .get(`${API}/users`)
      .set('Authorization', `Bearer ${accessToken}x`)
      .expect(401);
    // Un cuerpo mal formado que contiene la contraseña tampoco deja rastro.
    await request(t.http)
      .post(`${API}/auth/login`)
      .set('Content-Type', 'application/json')
      .send(`{"email":"${email}","password":"${contrasena}"`)
      .expect(400);

    const secretos = [contrasena, refreshToken, accessToken];
    const auditoria = await t.sql<
      { fila: string }[]
    >`select row_to_json(a)::text as fila from audit_log a`;
    for (const { fila } of auditoria) {
      for (const secreto of secretos) expect(fila).not.toContain(secreto);
      expect(fila).not.toContain('Bearer ');
    }
    expect(t.logs.length).toBeGreaterThan(0);
    // El log de peticiones registra estas rutas, sin la query ni las cabeceras.
    expect(t.logs.some((linea) => linea.includes(`GET ${API}/users 403`))).toBe(true);
    for (const linea of t.logs) {
      for (const secreto of secretos) expect(linea).not.toContain(secreto);
      expect(linea).not.toMatch(/Bearer [A-Za-z0-9]/);
    }
  });
});

describe('auditoría dentro de la transacción', () => {
  it('FR-038 si la auditoría falla dentro de la transacción el registro de usuario se revierte', async () => {
    const t = await crearAppPrueba({
      ajustar: (builder) =>
        builder.overrideProvider(AUDIT_RECORDER).useFactory({
          inject: [AuditLogRepository],
          factory: (real: AuditLogRepository) => ({
            registrar: (datos: DatosEntradaAuditoria, tx?: never) =>
              datos.accion === 'REGISTRO'
                ? Promise.reject(new Error('fallo simulado de la auditoría'))
                : real.registrar(datos, tx),
          }),
        }),
    });
    try {
      await t.limpiar();
      const email = emailUnico('revertido');

      const respuesta = await request(t.http)
        .post(`${API}/auth/register`)
        .set(desdeIp(ipAleatoria()))
        .send({ name: 'Ana Quispe', email, phone: '987654321', password: CONTRASENA })
        .expect(500);

      expect(respuesta.body).toEqual({
        statusCode: 500,
        code: 'ERROR_INTERNO',
        message: expect.any(String),
      });
      expect(respuesta.headers['set-cookie']).toBeUndefined();
      expect(await t.sql`select 1 from users where email = ${email}`).toHaveLength(0);
      expect(await t.sql`select 1 from auth_sessions`).toHaveLength(0);
      // Sin la cuenta, tampoco puede iniciar sesión.
      await request(t.http)
        .post(`${API}/auth/login`)
        .set(desdeIp(ipAleatoria()))
        .send({ email, password: CONTRASENA })
        .expect(401);
      await sesionDe(t, 'ADMIN'); // la app sigue funcionando después del fallo
    } finally {
      await t.cerrar();
    }
  });
});

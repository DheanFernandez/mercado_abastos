import request from 'supertest';
import {
  CONTRASENA,
  crearUsuario,
  emailUnico,
  sesionDe,
  type SesionDePrueba,
} from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { esperarToken } from './setup/activacion.js';
import { crearAppPrueba, RelojPrueba, type AppPrueba } from './setup/test-app.js';

const RUTA = '/api/v1/auth/activate';
const HORA = 3600_000;

describe('POST /api/v1/auth/activate', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  const reloj = new RelojPrueba();

  beforeAll(async () => {
    t = await crearAppPrueba({ reloj });
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
  });

  afterAll(async () => {
    await t.cerrar();
  });

  const activar = (token: string, password = 'clave-nueva-123', ip = ipAleatoria()) =>
    request(t.http).post(RUTA).set(desdeIp(ip)).send({ token, password });

  /** Crea una cuenta pendiente por la API y devuelve su id, email y token de activación. */
  async function crearPendiente() {
    const email = emailUnico('activar');
    const { body } = await request(t.http)
      .post('/api/v1/users')
      .set(admin.auth)
      .send({ name: 'Rosa Quispe', email, phone: '987654321', role: 'REPARTIDOR' })
      .expect(201);
    return { id: body.id as string, email, token: await esperarToken(t, email) };
  }

  it('FR-021 H5-6 el enlace válido activa la cuenta, abre sesión y no se puede reutilizar', async () => {
    const { id, email, token } = await crearPendiente();

    const respuesta = await activar(token, 'mi clave segura ñ').expect(200);

    expect(respuesta.body).toMatchObject({
      accessToken: expect.any(String),
      expiresIn: 900,
      user: { id, email, role: 'REPARTIDOR', status: 'ACTIVA', activatedAt: expect.any(String) },
    });
    const cookie = (respuesta.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/^__Secure-mr_rt=[A-Za-z0-9_-]{43};.*HttpOnly/);
    // La sesión abierta sirve: con el rol REPARTIDOR, GET /users responde 403 (no 401).
    await request(t.http)
      .get('/api/v1/users')
      .set({ Authorization: `Bearer ${respuesta.body.accessToken}` })
      .expect(403);

    const [auditoria] = await t.sql`
      select actor_id, actor_role, result, details from audit_log
      where action = 'CUENTA_ACTIVADA' and entity_id = ${id}`;
    expect(auditoria).toMatchObject({
      actor_id: id,
      actor_role: 'REPARTIDOR',
      result: 'OK',
      details: { sesionId: expect.any(String) },
    });

    const reuso = await activar(token, 'otra-clave-123').expect(400);
    expect(reuso.body).toMatchObject({ statusCode: 400, code: 'TOKEN_INVALIDO' });

    // La contraseña que vale es la de la activación.
    await request(t.http)
      .post('/api/v1/auth/login')
      .set(desdeIp(ipAleatoria()))
      .send({ email, password: 'mi clave segura ñ' })
      .expect(200);
  });

  it('FR-021a H5-7 un enlace usado, caducado (reloj + 72 h) o reemplazado por un reenvío se rechaza con TOKEN_INVALIDO', async () => {
    // Usado.
    const usado = await crearPendiente();
    await activar(usado.token).expect(200);
    expect((await activar(usado.token).expect(400)).body.code).toBe('TOKEN_INVALIDO');

    // Reemplazado por un reenvío.
    const reenviado = await crearPendiente();
    await request(t.http)
      .post(`/api/v1/users/${reenviado.id}/activation-link`)
      .set(admin.auth)
      .expect(202);
    const nuevo = await esperarToken(t, reenviado.email, reenviado.token);
    expect((await activar(reenviado.token).expect(400)).body.code).toBe('TOKEN_INVALIDO');

    // Caducado: vale hasta las 72 h, no después.
    const aTiempo = await crearPendiente();
    const tarde = await crearPendiente();
    reloj.avanzar(72 * HORA - 60_000);
    try {
      await activar(aTiempo.token).expect(200);
      reloj.avanzar(60_000);
      expect((await activar(tarde.token).expect(400)).body.code).toBe('TOKEN_INVALIDO');
    } finally {
      reloj.avanzar(-72 * HORA);
    }
    const [cuenta] = await t.sql`select status from users where id = ${tarde.id}`;
    expect(cuenta!.status).toBe('PENDIENTE_ACTIVACION');

    // El enlace del reenvío sí sirve.
    await activar(nuevo).expect(200);
  });

  it('FR-021a una cuenta pendiente no puede iniciar sesión', async () => {
    const pendiente = await crearUsuario(t, { rol: 'COMERCIANTE', estado: 'PENDIENTE_ACTIVACION' });

    const respuesta = await request(t.http)
      .post('/api/v1/auth/login')
      .set(desdeIp(ipAleatoria()))
      .send({ email: pendiente.email, password: CONTRASENA })
      .expect(401);

    expect(respuesta.body.code).toBe('CREDENCIALES_INVALIDAS');
  });

  it('FR-005 una contraseña nueva inválida responde 400 VALIDACION y no consume el enlace', async () => {
    const { token } = await crearPendiente();

    const respuesta = await activar(token, 'corta').expect(400);

    expect(respuesta.body).toMatchObject({
      code: 'VALIDACION',
      details: { campos: [{ campo: 'password', mensaje: expect.any(String) }] },
    });
    await activar(token).expect(200);
  });

  it('FR-011 el intento 11 de activación en una hora desde la misma IP responde 429', async () => {
    const ip = ipAleatoria();
    for (let i = 0; i < 10; i++) {
      await activar('x'.repeat(43), 'clave-nueva-123', ip).expect(400);
    }

    const respuesta = await activar('x'.repeat(43), 'clave-nueva-123', ip).expect(429);

    expect(respuesta.body).toMatchObject({ statusCode: 429, code: 'DEMASIADAS_PETICIONES' });
    expect(Number(respuesta.headers['retry-after'])).toBeGreaterThan(0);
  });
});

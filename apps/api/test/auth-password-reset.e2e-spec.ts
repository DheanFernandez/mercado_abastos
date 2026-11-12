import { createHash, randomBytes } from 'node:crypto';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import request from 'supertest';
import { EMAIL_SENDER } from '../src/modules/notifications/application/email-sender.port.js';
import type { ConsoleEmailSender } from '../src/modules/notifications/infrastructure/console-email-sender.js';
import { CONTRASENA, crearUsuario, emailUnico, sesionDe } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { crearAppPrueba, RelojPrueba, type AppPrueba } from './setup/test-app.js';

const FORGOT = '/api/v1/auth/password/forgot';
const RESET = '/api/v1/auth/password/reset';
const MINUTO = 60_000;
const RESPUESTA_UNICA = { message: 'Si el email está registrado, recibirás un enlace.' };
const ENLACE = /\/restablecer#t=([A-Za-z0-9_-]{43})/;
const sha256 = (texto: string) => createHash('sha256').update(texto).digest('hex');

const mediana = (valores: number[]) => {
  const orden = [...valores].sort((a, b) => a - b);
  return orden[Math.floor(orden.length / 2)]!;
};

const olvide = (t: AppPrueba, email: string, ip = ipAleatoria()) =>
  request(t.http).post(FORGOT).set(desdeIp(ip)).send({ email });
const restablecer = (
  t: AppPrueba,
  token: string,
  password = 'clave-nueva-123',
  ip = ipAleatoria(),
) => request(t.http).post(RESET).set(desdeIp(ip)).send({ token, password });
const login = (t: AppPrueba, email: string, password: string) =>
  request(t.http).post('/api/v1/auth/login').set(desdeIp(ipAleatoria())).send({ email, password });

/** Espera a que el worker termine los trabajos de las solicitudes ya respondidas. */
const terminarSolicitudes = (t: AppPrueba) => t.esperarRecuperaciones();

/** Token del último correo de recuperación enviado a `email` (con `distintoDe`, uno nuevo). */
async function tokenRecuperacion(t: AppPrueba, email: string, distintoDe?: string) {
  const limite = Date.now() + 5000;
  for (;;) {
    const token = ENLACE.exec((await t.esperarCorreo(email)).texto)?.[1];
    if (token && token !== distintoDe) return token;
    if (Date.now() > limite) throw new Error(`No llegó un enlace de recuperación nuevo a ${email}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Pide la recuperación por la API y devuelve el token del correo. */
async function pedirEnlace(t: AppPrueba, email: string, distintoDe?: string) {
  await olvide(t, email).expect(202);
  return tokenRecuperacion(t, email, distintoDe);
}

const auditoriaDe = (t: AppPrueba, accion: string, entidadId: string) =>
  t.sql<{ result: string; actor_id: string | null; details: Record<string, unknown> }[]>`
    select result, actor_id, details from audit_log
    where action = ${accion} and entity_id = ${entidadId} order by id`;

describe('recuperación de contraseña (H7)', () => {
  let t: AppPrueba;
  const reloj = new RelojPrueba();

  beforeAll(async () => {
    t = await crearAppPrueba({ reloj });
  });

  beforeEach(async () => {
    await terminarSolicitudes(t);
    await t.limpiar();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-017 SC-006 H7-1 mismo cuerpo, estado (202) y tiempo similar (criterio de research R4) para emails registrados y no registrados', async () => {
    // 3 rondas de calentamiento descartadas (conexiones, JIT) y 30 muestras por grupo; se comparan
    // las medianas con el umbral del 30 % de research R4.
    const CALENTAMIENTO = 3;
    const MUESTRAS = 30;
    const registrados = await Promise.all(
      Array.from({ length: CALENTAMIENTO + MUESTRAS }, () => crearUsuario(t)),
    );
    const tiempos = { registrado: [] as number[], noRegistrado: [] as number[] };
    const respuestas = new Set<string>();

    for (let i = 0; i < CALENTAMIENTO + MUESTRAS; i++) {
      for (const caso of ['registrado', 'noRegistrado'] as const) {
        const email = caso === 'registrado' ? registrados[i]!.email : emailUnico('nadie');
        const inicio = performance.now();
        const respuesta = await olvide(t, email);
        if (i >= CALENTAMIENTO) tiempos[caso].push(performance.now() - inicio);
        respuestas.add(JSON.stringify({ status: respuesta.status, body: respuesta.body }));
        // Fuera de la medición: que el worker de esta solicitud no compita por CPU con la siguiente.
        await terminarSolicitudes(t);
      }
    }

    expect([...respuestas]).toEqual([JSON.stringify({ status: 202, body: RESPUESTA_UNICA })]);
    expect(tiempos.registrado).toHaveLength(MUESTRAS);
    expect(tiempos.noRegistrado).toHaveLength(MUESTRAS);
    const [a, b] = [mediana(tiempos.registrado), mediana(tiempos.noRegistrado)];
    expect(Math.abs(a - b) / Math.max(a, b)).toBeLessThan(0.3);
  }, 30000);

  it('FR-018 H7-2 solo el email registrado recibe el correo con /restablecer#t=', async () => {
    const usuario = await crearUsuario(t);
    const nadie = emailUnico('nadie');

    const token = await pedirEnlace(t, usuario.email);
    await olvide(t, nadie).expect(202);
    await terminarSolicitudes(t);

    // Solo se guarda el SHA-256 del token, con 30 min de validez (FR-018, FR-020).
    const filas = await t.sql<{ token_hash: string; minutos: number }[]>`
      select token_hash, extract(epoch from expires_at - created_at)::int / 60 as minutos
      from auth_one_time_tokens where user_id = ${usuario.id} and purpose = 'RECUPERACION'`;
    expect(filas).toEqual([{ token_hash: sha256(token), minutos: 30 }]);
    const [{ n }] = (await t.sql`
      select count(*)::int as n from auth_one_time_tokens where token_hash = ${token}`) as [
      { n: number },
    ];
    expect(n).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const sender = t.app.get<ConsoleEmailSender>(EMAIL_SENDER);
    expect(sender.ultimoPara(nadie)).toBeUndefined();
    // RB-12: las dos solicitudes quedan auditadas, sin el token.
    expect(await auditoriaDe(t, 'RECUPERACION_SOLICITADA', usuario.email)).toEqual([
      { result: 'OK', actor_id: null, details: { correo: 'ENCOLADO' } },
    ]);
    expect(await auditoriaDe(t, 'RECUPERACION_SOLICITADA', nadie)).toEqual([
      { result: 'OK', actor_id: null, details: {} },
    ]);
  });

  it('FR-019 H7-3 el enlace cambia la contraseña y cierra la sesión abierta en otro dispositivo', async () => {
    const otroDispositivo = await sesionDe(t, 'CLIENTE');
    const { email } = otroDispositivo.usuario;
    // Con sesión válida pero sin permiso: 403.
    await request(t.http).get('/api/v1/users').set(otroDispositivo.auth).expect(403);

    const token = await pedirEnlace(t, email);
    await restablecer(t, token, 'otra clave nueva').expect(204);

    const despues = await request(t.http).get('/api/v1/users').set(otroDispositivo.auth);
    expect(despues.status).toBe(401);
    expect(despues.body.code).toBe('SESION_INVALIDA');
    const [sesion] = await t.sql`
      select revoke_reason from auth_sessions where id = ${otroDispositivo.sesionId}`;
    expect(sesion!.revoke_reason).toBe('RESTABLECIMIENTO');
    await login(t, email, CONTRASENA).expect(401);
    await login(t, email, 'otra clave nueva').expect(200);
    expect(await auditoriaDe(t, 'RECUPERACION_USADA', otroDispositivo.usuario.id)).toEqual([
      { result: 'OK', actor_id: otroDispositivo.usuario.id, details: { sesionesCerradas: 1 } },
    ]);
  });

  it('FR-018 H7-4 un enlace usado o con más de 30 min se rechaza con TOKEN_INVALIDO', async () => {
    const usuario = await crearUsuario(t);
    const usado = await pedirEnlace(t, usuario.email);
    await restablecer(t, usado).expect(204);

    const reuso = await restablecer(t, usado, 'tercera clave').expect(400);
    expect(reuso.body).toMatchObject({ statusCode: 400, code: 'TOKEN_INVALIDO' });
    expect(reuso.body.message).toMatch(/pide uno nuevo/i);

    const caducado = await pedirEnlace(t, usuario.email, usado);
    reloj.avanzar(30 * MINUTO + 1000);
    try {
      const respuesta = await restablecer(t, caducado, 'tercera clave').expect(400);
      expect(respuesta.body.code).toBe('TOKEN_INVALIDO');
    } finally {
      reloj.avanzar(-(30 * MINUTO + 1000));
    }
    // Ninguno de los dos rechazos cambió la contraseña.
    await login(t, usuario.email, 'clave-nueva-123').expect(200);
  });

  it('FR-018 H7-5 de dos enlaces seguidos solo vale el último', async () => {
    const usuario = await crearUsuario(t);
    const primero = await pedirEnlace(t, usuario.email);
    const segundo = await pedirEnlace(t, usuario.email, primero);

    const rechazo = await restablecer(t, primero).expect(400);
    expect(rechazo.body.code).toBe('TOKEN_INVALIDO');
    await restablecer(t, segundo).expect(204);
  });

  it('FR-017 H7-6 una cuenta suspendida no recibe enlace', async () => {
    const suspendida = await crearUsuario(t, { estado: 'SUSPENDIDA' });
    const pendiente = await crearUsuario(t, { rol: 'REPARTIDOR', estado: 'PENDIENTE_ACTIVACION' });

    for (const email of [suspendida.email, pendiente.email]) {
      const respuesta = await olvide(t, email).expect(202);
      expect(respuesta.body).toEqual(RESPUESTA_UNICA);
    }
    await terminarSolicitudes(t);

    const [{ n }] = (await t.sql`
      select count(*)::int as n from auth_one_time_tokens where purpose = 'RECUPERACION'`) as [
      { n: number },
    ];
    expect(n).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const sender = t.app.get<ConsoleEmailSender>(EMAIL_SENDER);
    expect(sender.ultimoPara(suspendida.email)).toBeUndefined();
    expect(sender.ultimoPara(pendiente.email)).toBeUndefined();
  });

  it('FR-027 suspender invalida un enlace de recuperación pendiente', async () => {
    const admin = await sesionDe(t, 'ADMIN');
    const usuario = await crearUsuario(t);
    const token = await pedirEnlace(t, usuario.email);

    await request(t.http)
      .post(`/api/v1/users/${usuario.id}/suspension`)
      .set(admin.auth)
      .send({ reason: 'Incidencia grave con un pedido' })
      .expect(200);

    const respuesta = await restablecer(t, token).expect(400);
    expect(respuesta.body.code).toBe('TOKEN_INVALIDO');
  });

  it('FR-019 restablecer levanta el bloqueo por intentos fallidos', async () => {
    const usuario = await crearUsuario(t);
    for (let i = 0; i < 5; i++) await login(t, usuario.email, 'incorrecta').expect(401);
    const bloqueado = await login(t, usuario.email, CONTRASENA).expect(429);
    expect(bloqueado.body.code).toBe('CUENTA_BLOQUEADA_TEMPORALMENTE');

    const token = await pedirEnlace(t, usuario.email);
    await restablecer(t, token).expect(204);

    await login(t, usuario.email, 'clave-nueva-123').expect(200);
  });

  it('FR-011 la sexta solicitud en una hora desde la misma IP responde 429', async () => {
    const ip = ipAleatoria();
    for (let i = 0; i < 5; i++) await olvide(t, emailUnico('ip'), ip).expect(202);

    const respuesta = await olvide(t, emailUnico('ip'), ip).expect(429);

    expect(respuesta.body).toMatchObject({ statusCode: 429, code: 'DEMASIADAS_PETICIONES' });
    expect(Number(respuesta.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('FR-017 202 idéntico para email existente e inexistente y el correo llega vía worker', async () => {
    const usuario = await crearUsuario(t);
    const nadie = emailUnico('nadie');

    const [existente, inexistente] = [
      await olvide(t, usuario.email).expect(202),
      await olvide(t, nadie).expect(202),
    ];

    expect(existente.body).toEqual(RESPUESTA_UNICA);
    expect(inexistente.body).toEqual(existente.body);
    // Los dos casos encolaron un trabajo; solo el registrado termina en un correo, que envía el worker.
    const correo = await t.esperarCorreo(usuario.email);
    expect(ENLACE.test(correo.texto)).toBe(true);
    await terminarSolicitudes(t);
    expect(await auditoriaDe(t, 'RECUPERACION_SOLICITADA', nadie)).toHaveLength(1);
    expect(t.app.get<ConsoleEmailSender>(EMAIL_SENDER).ultimoPara(nadie)).toBeUndefined();
  });

  it('FR-017 FR-018 el trabajo encolado lleva solo email, ip y requestId, y la auditoría guarda esa IP', async () => {
    const usuario = await crearUsuario(t);
    const ip = ipAleatoria();
    await olvide(t, usuario.email, ip).expect(202);
    const token = await tokenRecuperacion(t, usuario.email);
    await terminarSolicitudes(t);

    const trabajos = await trabajosDeRecuperacion();

    expect(trabajos).toHaveLength(1);
    expect(Object.keys(trabajos[0]!.data).sort()).toEqual(['email', 'ip', 'requestId']);
    expect(trabajos[0]!.data).toMatchObject({ email: usuario.email, ip });
    expect(trabajos[0]!.data.requestId).toEqual(expect.any(String));
    // La auditoría del worker guarda la IP y el request_id de la petición (FR-035).
    const [fila] = await t.sql<{ ip: string; request_id: string }[]>`
      select host(ip) as ip, request_id from audit_log
      where action = 'RECUPERACION_SOLICITADA' and entity_id = ${usuario.email}`;
    expect(fila).toEqual({ ip, request_id: trabajos[0]!.data.requestId });
    // Ni el token ni su hash viajan en Redis dentro del trabajo, y caducan a la hora (completado).
    expect(JSON.stringify(trabajos[0]!.toJSON())).not.toContain(token);
    expect(JSON.stringify(trabajos[0]!.toJSON())).not.toContain(sha256(token));
    expect(trabajos[0]!.opts).toMatchObject({
      attempts: 5,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: { age: 3_600 },
      removeOnFail: { age: 86_400 },
    });
  });

  it('FR-011 con el límite por IP agotado no se encola nada', async () => {
    const ip = ipAleatoria();
    for (let i = 0; i < 5; i++) await olvide(t, emailUnico('ip'), ip).expect(202);
    const limitado = emailUnico('limitado');

    await olvide(t, limitado, ip).expect(429);
    await terminarSolicitudes(t);

    const emails = (await trabajosDeRecuperacion()).map((trabajo) => trabajo.data.email);
    expect(emails).toHaveLength(5);
    expect(emails).not.toContain(limitado);
  });
});

/** Trabajos de la cola `recuperacion` en cualquier estado, leídos directamente de Redis. */
async function trabajosDeRecuperacion() {
  const conexion = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
  const cola = new Queue<{ email: string; ip: string | null; requestId: string | null }>(
    'recuperacion',
    { connection: conexion },
  );
  try {
    return await cola.getJobs(['completed', 'waiting', 'active', 'delayed', 'failed']);
  } finally {
    await cola.close();
    conexion.disconnect();
  }
}

describe('restablecimiento sin Redis (principio V)', () => {
  let t: AppPrueba;

  beforeAll(async () => {
    t = await crearAppPrueba({ redisCaido: true, capturarLogs: true });
    await t.sql`truncate users, auth_sessions, auth_refresh_tokens, auth_one_time_tokens, account_status_log cascade`;
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('Principio V FR-017 sin Redis responde 503 SERVICIO_NO_DISPONIBLE igual para todos y sin el email en el log', async () => {
    const usuario = await crearUsuario(t);
    const nadie = emailUnico('nadie');

    const respuestas = [];
    for (const email of [usuario.email, nadie]) {
      const inicio = performance.now();
      respuestas.push({ respuesta: await olvide(t, email), ms: performance.now() - inicio });
    }

    for (const { respuesta, ms } of respuestas) {
      expect(respuesta.status).toBe(503);
      expect(respuesta.body.code).toBe('SERVICIO_NO_DISPONIBLE');
      expect(ms).toBeLessThan(3000);
    }
    expect(respuestas[0]!.respuesta.body).toEqual(respuestas[1]!.respuesta.body);
    // Nada llegó a procesarse: ni enlace emitido ni correo.
    const [{ n }] = (await t.sql`
      select count(*)::int as n from auth_one_time_tokens where purpose = 'RECUPERACION'`) as [
      { n: number },
    ];
    expect(n).toBe(0);
    // El error queda en el log (LoggerSeguro) sin revelar ningún email.
    const registrado = t.logs.filter((linea) => /recuperación/i.test(linea));
    expect(registrado.length).toBeGreaterThanOrEqual(2);
    expect(t.logs.join('\n')).not.toContain(usuario.email);
    expect(t.logs.join('\n')).not.toContain(nadie);
  });

  it('FR-019 Principio V sin Redis el restablecimiento también levanta el bloqueo (respaldo con audit_log)', async () => {
    const usuario = await crearUsuario(t);
    for (let i = 0; i < 5; i++) await login(t, usuario.email, 'incorrecta').expect(401);
    await login(t, usuario.email, CONTRASENA).expect(429);
    // Sin Redis el correo no se encola: el enlace se emite directamente en la BD, como lo haría
    // la solicitud (solo su SHA-256, 30 min).
    const token = randomBytes(32).toString('base64url');
    await t.sql`
      insert into auth_one_time_tokens (user_id, purpose, token_hash, sent_to, created_at, expires_at)
      values (${usuario.id}, 'RECUPERACION', ${sha256(token)}, ${usuario.email}, now(),
              now() + interval '30 minutes')`;

    await restablecer(t, token).expect(204);

    await login(t, usuario.email, 'clave-nueva-123').expect(200);
  });
});

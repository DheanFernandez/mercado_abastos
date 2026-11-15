import request from 'supertest';
import { CONTRASENA, crearUsuario, emailUnico } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { crearAppPrueba, RelojPrueba, type AppPrueba } from './setup/test-app.js';

const RUTA = '/api/v1/auth/login';
const QUINCE_MIN = 15 * 60_000;

const mediana = (valores: number[]) => {
  const orden = [...valores].sort((a, b) => a - b);
  return orden[Math.floor(orden.length / 2)]!;
};

function login(t: AppPrueba, email: string, password: string, ip = ipAleatoria()) {
  return request(t.http).post(RUTA).set(desdeIp(ip)).send({ email, password });
}

describe('POST /api/v1/auth/login', () => {
  let t: AppPrueba;
  const reloj = new RelojPrueba();

  beforeAll(async () => {
    t = await crearAppPrueba({ reloj });
  });

  beforeEach(async () => {
    await t.limpiar();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-008 login con el email en cualquier combinación de mayúsculas', async () => {
    const usuario = await crearUsuario(t, { email: emailUnico('login') });

    const respuesta = await login(t, `  ${usuario.email.toUpperCase()} `, CONTRASENA).expect(200);

    expect(respuesta.body).toMatchObject({
      accessToken: expect.any(String),
      expiresIn: 900,
      user: { id: usuario.id, email: usuario.email, role: 'CLIENTE', status: 'ACTIVA' },
    });
    const cookie = (respuesta.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/^__Secure-mr_rt=[A-Za-z0-9_-]{43};.*HttpOnly/);
    const [auditoria] = await t.sql`
      select actor_id, actor_role, entity_type, result from audit_log
      where action = 'LOGIN_OK' and entity_id = ${usuario.id}`;
    expect(auditoria).toMatchObject({
      actor_id: usuario.id,
      actor_role: 'CLIENTE',
      entity_type: 'USUARIO',
      result: 'OK',
    });
  });

  it('FR-009 SC-006 mismo cuerpo y estado (401 CREDENCIALES_INVALIDAS) para email inexistente y contraseña incorrecta, con tiempos similares según el criterio de research R4', async () => {
    // 3 rondas de calentamiento descartadas (conexiones, JIT, primer argon2) y 30 muestras por grupo;
    // se comparan las medianas con el umbral del 30 % de research R4.
    const CALENTAMIENTO = 3;
    const MUESTRAS = 30;
    const existentes = await Promise.all(
      Array.from({ length: CALENTAMIENTO + MUESTRAS }, () => crearUsuario(t)),
    );
    const tiempos = { existente: [] as number[], inexistente: [] as number[] };
    const cuerpos = new Set<string>();

    for (let i = 0; i < CALENTAMIENTO + MUESTRAS; i++) {
      for (const caso of ['existente', 'inexistente'] as const) {
        const email = caso === 'existente' ? existentes[i]!.email : emailUnico('nadie');
        const inicio = performance.now();
        const respuesta = await login(t, email, 'contraseña-incorrecta');
        if (i >= CALENTAMIENTO) tiempos[caso].push(performance.now() - inicio);
        expect(respuesta.status).toBe(401);
        cuerpos.add(JSON.stringify(respuesta.body));
      }
    }

    expect([...cuerpos]).toEqual([
      JSON.stringify({
        statusCode: 401,
        code: 'CREDENCIALES_INVALIDAS',
        message: 'Email o contraseña incorrectos.',
      }),
    ]);
    expect(tiempos.existente).toHaveLength(MUESTRAS);
    expect(tiempos.inexistente).toHaveLength(MUESTRAS);
    const [a, b] = [mediana(tiempos.existente), mediana(tiempos.inexistente)];
    expect(Math.abs(a - b) / Math.max(a, b)).toBeLessThan(0.3);
  }, 30000);

  it('FR-010 el sexto intento tras 5 fallos se rechaza con 429 CUENTA_BLOQUEADA_TEMPORALMENTE y Retry-After aunque la contraseña sea correcta, y se admite al avanzar el reloj 15 min', async () => {
    const usuario = await crearUsuario(t);
    for (let i = 0; i < 5; i++) await login(t, usuario.email, 'incorrecta').expect(401);

    const bloqueado = await login(t, usuario.email, CONTRASENA).expect(429);

    expect(bloqueado.body).toMatchObject({
      statusCode: 429,
      code: 'CUENTA_BLOQUEADA_TEMPORALMENTE',
    });
    const espera = Number(bloqueado.headers['retry-after']);
    expect(espera).toBeGreaterThan(890);
    expect(espera).toBeLessThanOrEqual(900);
    const causas = await t.sql<{ causa: string }[]>`
      select details->>'causa' as causa from audit_log
      where action = 'LOGIN_FALLIDO' and entity_id = ${usuario.email} order by id`;
    expect(causas.map((c) => c.causa)).toEqual([...Array(5).fill('CREDENCIALES'), 'BLOQUEO']);

    reloj.avanzar(QUINCE_MIN);
    await login(t, usuario.email, CONTRASENA).expect(200);
  });

  it('FR-010 un login correcto reinicia el contador de fallos', async () => {
    const usuario = await crearUsuario(t);
    for (let i = 0; i < 4; i++) await login(t, usuario.email, 'incorrecta').expect(401);
    await login(t, usuario.email, CONTRASENA).expect(200);
    for (let i = 0; i < 4; i++) await login(t, usuario.email, 'incorrecta').expect(401);

    await login(t, usuario.email, CONTRASENA).expect(200);
  });

  it('FR-012 una cuenta suspendida con contraseña correcta recibe 403 CUENTA_SUSPENDIDA', async () => {
    const usuario = await crearUsuario(t, { estado: 'SUSPENDIDA', rol: 'REPARTIDOR' });

    const respuesta = await login(t, usuario.email, CONTRASENA).expect(403);
    expect(respuesta.body).toMatchObject({ statusCode: 403, code: 'CUENTA_SUSPENDIDA' });
    expect(respuesta.headers['set-cookie']).toBeUndefined();

    const incorrecta = await login(t, usuario.email, 'incorrecta').expect(401);
    expect(incorrecta.body.code).toBe('CREDENCIALES_INVALIDAS');
  });

  it('FR-021a SC-006 una cuenta pendiente de activación responde como credenciales inválidas y se bloquea igual que cualquier email', async () => {
    const usuario = await crearUsuario(t, { estado: 'PENDIENTE_ACTIVACION', rol: 'COMERCIANTE' });

    for (let i = 0; i < 5; i++) {
      const respuesta = await login(t, usuario.email, CONTRASENA).expect(401);
      expect(respuesta.body.code).toBe('CREDENCIALES_INVALIDAS');
    }
    const bloqueado = await login(t, usuario.email, CONTRASENA).expect(429);
    expect(bloqueado.body.code).toBe('CUENTA_BLOQUEADA_TEMPORALMENTE');
    const causas = await t.sql<{ causa: string }[]>`
      select details->>'causa' as causa from audit_log
      where action = 'LOGIN_FALLIDO' and entity_id = ${usuario.email} order by id`;
    expect(causas.map((c) => c.causa)).toEqual([...Array(5).fill('PENDIENTE'), 'BLOQUEO']);
  });

  it('FR-010 se bloquea igual un email no registrado', async () => {
    const email = emailUnico('inexistente');
    for (let i = 0; i < 5; i++) await login(t, email, 'lo-que-sea').expect(401);

    const respuesta = await login(t, email, 'lo-que-sea').expect(429);
    expect(respuesta.body.code).toBe('CUENTA_BLOQUEADA_TEMPORALMENTE');
  });

  it('FR-011 el intento 21 en 15 min desde la misma IP responde 429 DEMASIADAS_PETICIONES', async () => {
    const ip = ipAleatoria();
    for (let i = 0; i < 20; i++) await login(t, emailUnico('ip'), 'x', ip).expect(401);

    const respuesta = await login(t, emailUnico('ip'), 'x', ip).expect(429);

    expect(respuesta.body).toMatchObject({ statusCode: 429, code: 'DEMASIADAS_PETICIONES' });
    expect(Number(respuesta.headers['retry-after'])).toBeGreaterThan(0);
    await login(t, emailUnico('ip'), 'x', ipAleatoria()).expect(401);
  });

  it('FR-005 un cuerpo inválido responde 400 VALIDACION sin intentar el login', async () => {
    const respuesta = await request(t.http)
      .post(RUTA)
      .set(desdeIp(ipAleatoria()))
      .send({ email: 'no-es-email', password: '' })
      .expect(400);

    expect(respuesta.body.details.campos.map((c: { campo: string }) => c.campo).sort()).toEqual([
      'email',
      'password',
    ]);
  });
});

describe('POST /api/v1/auth/login sin Redis', () => {
  let t: AppPrueba;

  beforeAll(async () => {
    t = await crearAppPrueba({ redisCaido: true });
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('Principio V R5 sin Redis el bloqueo por email se mantiene usando audit_log y cada petición responde en menos de 1 s', async () => {
    const usuario = await crearUsuario(t);
    const medir = async (password: string, estado: number) => {
      const inicio = performance.now();
      const respuesta = await login(t, usuario.email, password).expect(estado);
      expect(performance.now() - inicio).toBeLessThan(1000);
      return respuesta;
    };

    for (let i = 0; i < 5; i++) await medir('incorrecta', 401);
    const bloqueado = await medir(CONTRASENA, 429);

    expect(bloqueado.body.code).toBe('CUENTA_BLOQUEADA_TEMPORALMENTE');
    expect(Number(bloqueado.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('Principio V R5 sin Redis una cuenta pendiente también se bloquea tras 5 fallos', async () => {
    const usuario = await crearUsuario(t, { estado: 'PENDIENTE_ACTIVACION', rol: 'REPARTIDOR' });

    for (let i = 0; i < 5; i++) await login(t, usuario.email, CONTRASENA).expect(401);
    const bloqueado = await login(t, usuario.email, CONTRASENA).expect(429);
    expect(bloqueado.body.code).toBe('CUENTA_BLOQUEADA_TEMPORALMENTE');
  });

  it('Principio V R5 sin Redis el límite por IP se desactiva y el login funciona', async () => {
    const usuario = await crearUsuario(t);
    const ip = ipAleatoria();

    for (let i = 0; i < 22; i++) await login(t, usuario.email, CONTRASENA, ip).expect(200);
  });
});

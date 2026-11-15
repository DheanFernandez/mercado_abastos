import request from 'supertest';
import {
  TOKEN_SERVICE,
  type TokenService,
} from '../src/modules/auth/application/ports/token.service.js';
import { emailUnico } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const RUTA = '/api/v1/auth/register';

const datos = (cambios: Record<string, unknown> = {}) => ({
  name: 'Ana Quispe',
  email: emailUnico('registro'),
  phone: '987 654 321',
  password: 'contraseña muy segura 😀',
  ...cambios,
});

describe('POST /api/v1/auth/register', () => {
  let t: AppPrueba;

  beforeAll(async () => {
    t = await crearAppPrueba({ capturarLogs: true });
  });

  beforeEach(async () => {
    await t.limpiar();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  const registrar = (cuerpo: object, ip = ipAleatoria()) =>
    request(t.http).post(RUTA).set(desdeIp(ip)).send(cuerpo);

  it('FR-004 FR-007 registro 201 con accessToken y cookie __Secure-mr_rt HttpOnly, SameSite=Lax, Path=/api/v1/auth', async () => {
    const cuerpo = datos({ email: '  Ana.Registro@Mail.COM ' });
    const respuesta = await registrar(cuerpo).expect(201);

    expect(respuesta.body).toEqual({
      accessToken: expect.any(String),
      expiresIn: 900,
      user: {
        id: expect.any(String),
        name: 'Ana Quispe',
        email: 'ana.registro@mail.com',
        phone: '987654321',
        role: 'CLIENTE',
        status: 'ACTIVA',
        createdAt: expect.any(String),
        activatedAt: expect.any(String),
      },
    });
    expect(respuesta.headers['cache-control']).toBe('no-store');

    const cookies = respuesta.headers['set-cookie'] as unknown as string[];
    expect(cookies).toHaveLength(1);
    const cookie = cookies[0]!;
    expect(cookie).toMatch(/^__Secure-mr_rt=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain('Path=/api/v1/auth');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toMatch(/Max-Age=259(1|2)\d{3}/);
    expect(cookie).not.toContain('Domain=');

    // FR-007: el access token corresponde a una sesión abierta del usuario nuevo.
    const claims = await t.app
      .get<TokenService>(TOKEN_SERVICE)
      .verificar(respuesta.body.accessToken);
    expect(claims).toMatchObject({ usuarioId: respuesta.body.user.id, rol: 'CLIENTE' });
    const [sesion] = await t.sql`
      select user_id, revoked_at, idle_timeout_seconds from auth_sessions where id = ${claims!.sesionId}`;
    expect(sesion).toMatchObject({
      user_id: respuesta.body.user.id,
      revoked_at: null,
      idle_timeout_seconds: 604800,
    });

    const [usuario] = await t.sql`
      select role, status, created_via, password_hash from users where id = ${respuesta.body.user.id}`;
    expect(usuario).toMatchObject({
      role: 'CLIENTE',
      status: 'ACTIVA',
      created_via: 'AUTORREGISTRO',
    });
    expect(usuario!.password_hash).toMatch(/^\$argon2id\$/);

    const [auditoria] = await t.sql`
      select actor_id, action, entity_type, result, host(ip) as ip, request_id
      from audit_log where action = 'REGISTRO' and entity_id = ${respuesta.body.user.id}`;
    expect(auditoria).toMatchObject({
      actor_id: respuesta.body.user.id,
      entity_type: 'USUARIO',
      result: 'OK',
      request_id: respuesta.headers['x-request-id'],
    });
  });

  it('FR-003 Ana@Mail.com y ana@mail.com chocan con 409 EMAIL_EN_USO', async () => {
    const email = emailUnico('choque');
    await registrar(datos({ email: email.replace(/^c/, 'C').toUpperCase() })).expect(201);

    const respuesta = await registrar(datos({ email })).expect(409);

    expect(respuesta.body).toEqual({
      statusCode: 409,
      code: 'EMAIL_EN_USO',
      message: expect.any(String),
    });
    const [{ total }] =
      await t.sql`select count(*)::int as total from users where email = ${email}`;
    expect(total).toBe(1);
  });

  it('FR-005 FR-041 400 VALIDACION indicando el campo (contraseña de 7, email y teléfono inválidos)', async () => {
    const respuesta = await registrar(
      datos({ password: '1234567', email: 'ana@', phone: '88765432' }),
    ).expect(400);

    expect(respuesta.body).toMatchObject({ statusCode: 400, code: 'VALIDACION' });
    expect(respuesta.body.details.campos).toEqual(
      expect.arrayContaining([
        { campo: 'password', mensaje: 'La contraseña debe tener al menos 8 caracteres.' },
        { campo: 'email', mensaje: 'El email no tiene un formato válido.' },
        { campo: 'phone', mensaje: 'El teléfono debe tener 9 dígitos y empezar por 9.' },
      ]),
    );
    expect(respuesta.body.details.campos).toHaveLength(3);
    const [{ total }] = await t.sql`select count(*)::int as total from users`;
    expect(total).toBe(0);
  });

  it('FR-006 un rol ADMIN enviado crea un CLIENTE', async () => {
    const respuesta = await registrar(datos({ role: 'ADMIN', status: 'SUSPENDIDA' })).expect(201);

    expect(respuesta.body.user).toMatchObject({ role: 'CLIENTE', status: 'ACTIVA' });
  });

  it('FR-011 el sexto registro en una hora desde la misma IP responde 429 con Retry-After', async () => {
    const ip = ipAleatoria();
    for (let i = 0; i < 5; i++) await registrar(datos(), ip).expect(201);

    const respuesta = await registrar(datos(), ip).expect(429);

    expect(respuesta.body).toMatchObject({ statusCode: 429, code: 'DEMASIADAS_PETICIONES' });
    const espera = Number(respuesta.headers['retry-after']);
    expect(espera).toBeGreaterThan(0);
    expect(espera).toBeLessThanOrEqual(3600);
    // Otra IP sigue pudiendo registrarse.
    await registrar(datos(), ipAleatoria()).expect(201);
  });

  it('SC-008 la contraseña no aparece en users, audit_log ni en los logs capturados', async () => {
    const contrasena = 'Contraseña-Única-SC008-✓';
    const respuesta = await registrar(datos({ password: contrasena })).expect(201);
    // Un error de validación y un email repetido también pasan por los logs y el filtro.
    await registrar(datos({ password: contrasena, phone: '1' })).expect(400);
    await registrar(datos({ password: contrasena, email: respuesta.body.user.email })).expect(409);

    const usuarios = await t.sql`select row_to_json(u)::text as fila from users u`;
    const auditoria = await t.sql`select row_to_json(a)::text as fila from audit_log a`;
    for (const { fila } of [...usuarios, ...auditoria]) expect(fila).not.toContain(contrasena);
    for (const linea of t.logs) expect(linea).not.toContain(contrasena);
  });
});

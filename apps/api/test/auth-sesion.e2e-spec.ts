import { Controller, Get } from '@nestjs/common';
import type { Rol } from '@mercado/shared';
import request from 'supertest';
import { TODOS_LOS_ROLES } from '../src/modules/auth/domain/rol.js';
import { Roles } from '../src/modules/auth/presentation/decorators/roles.decorator.js';
import {
  UsuarioActual,
  type UsuarioAutenticado,
} from '../src/modules/auth/presentation/decorators/usuario-actual.decorator.js';
import { CONTRASENA, crearUsuario } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { testEnv } from './setup/test-env.js';
import { crearAppPrueba, RelojPrueba, type AppPrueba } from './setup/test-app.js';

const API = '/api/v1';
const ORIGEN = testEnv.APP_WEB_URL;
const MIN = 60_000;
const DIA = 24 * 60 * MIN;

// Ruta protegida solo de prueba, para cualquier usuario autenticado.
@Controller('prueba-sesion')
class RutaProtegida {
  @Roles(...TODOS_LOS_ROLES)
  @Get('yo')
  yo(@UsuarioActual() usuario: UsuarioAutenticado) {
    return usuario;
  }
}

interface Dispositivo {
  accessToken: string;
  cookie: string;
}

const cookieDe = (respuesta: request.Response) =>
  ((respuesta.headers['set-cookie'] as unknown as string[] | undefined) ?? [])
    .map((c) => c.split(';')[0]!)
    .find((c) => c.startsWith('__Secure-mr_rt='));

async function iniciarSesion(t: AppPrueba, email: string): Promise<Dispositivo> {
  const respuesta = await request(t.http)
    .post(`${API}/auth/login`)
    .set(desdeIp(ipAleatoria()))
    .send({ email, password: CONTRASENA })
    .expect(200);
  return { accessToken: respuesta.body.accessToken, cookie: cookieDe(respuesta)! };
}

const refrescar = (
  t: AppPrueba,
  cookie?: string,
  origen: string | null = ORIGEN,
  ip = ipAleatoria(),
) => {
  const req = request(t.http).post(`${API}/auth/refresh`).set(desdeIp(ip));
  if (cookie) req.set('Cookie', cookie);
  if (origen) req.set('Origin', origen);
  return req;
};

const cerrarSesion = (
  t: AppPrueba,
  opciones: { cookie?: string; bearer?: string; origen?: string | null; ip?: string } = {},
) => {
  const req = request(t.http)
    .post(`${API}/auth/logout`)
    .set(desdeIp(opciones.ip ?? ipAleatoria()));
  if (opciones.cookie) req.set('Cookie', opciones.cookie);
  if (opciones.bearer) req.set('Authorization', `Bearer ${opciones.bearer}`);
  const origen = opciones.origen === undefined ? ORIGEN : opciones.origen;
  if (origen) req.set('Origin', origen);
  return req;
};

const yo = (t: AppPrueba, accessToken: string) =>
  request(t.http).get(`${API}/prueba-sesion/yo`).set('Authorization', `Bearer ${accessToken}`);

/** Refresca y devuelve el dispositivo con el token y la cookie nuevos. */
async function renovar(t: AppPrueba, dispositivo: Dispositivo): Promise<Dispositivo> {
  const respuesta = await refrescar(t, dispositivo.cookie).expect(200);
  return { accessToken: respuesta.body.accessToken, cookie: cookieDe(respuesta)! };
}

async function usuarioCon(t: AppPrueba, rol: Rol) {
  return crearUsuario(t, { rol });
}

describe('sesión: logout, refresh y expiración (H4)', () => {
  let t: AppPrueba;
  const reloj = new RelojPrueba();

  beforeAll(async () => {
    t = await crearAppPrueba({ reloj, controladores: [RutaProtegida] });
  });

  beforeEach(async () => {
    await t.limpiar();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-013 H4-1 tras el logout el mismo access token recibe 401 y la cookie ya no refresca', async () => {
    const usuario = await usuarioCon(t, 'CLIENTE');
    const movil = await iniciarSesion(t, usuario.email);
    await yo(t, movil.accessToken).expect(200);

    const salida = await cerrarSesion(t, { cookie: movil.cookie }).expect(204);
    expect((salida.headers['set-cookie'] as unknown as string[])[0]).toMatch(
      /^__Secure-mr_rt=;.*Expires=Thu, 01 Jan 1970/,
    );

    const despues = await yo(t, movil.accessToken).expect(401);
    expect(despues.body.code).toBe('SESION_INVALIDA');
    expect((await refrescar(t, movil.cookie).expect(401)).body.code).toBe('SESION_INVALIDA');

    const [auditoria] = await t.sql`
      select actor_id, entity_type, result from audit_log where action = 'LOGOUT' and actor_id = ${usuario.id}`;
    expect(auditoria).toMatchObject({ actor_id: usuario.id, entity_type: 'SESION', result: 'OK' });
    const [sesion] = await t.sql`
      select revoke_reason from auth_sessions where user_id = ${usuario.id}`;
    expect(sesion!.revoke_reason).toBe('LOGOUT');
  });

  it('FR-014 H4-4 la sesión del otro dispositivo sigue activa', async () => {
    const usuario = await usuarioCon(t, 'COMERCIANTE');
    const movil = await iniciarSesion(t, usuario.email);
    const portatil = await iniciarSesion(t, usuario.email);

    await cerrarSesion(t, { cookie: movil.cookie }).expect(204);

    await yo(t, movil.accessToken).expect(401);
    await yo(t, portatil.accessToken).expect(200);
    await renovar(t, portatil);
  });

  it('FR-015 H4-2 un admin inactivo 31 min y un cliente inactivo 7 días + 1 min deben volver a iniciar sesión', async () => {
    const admin = await iniciarSesion(t, (await usuarioCon(t, 'ADMIN')).email);
    const cliente = await iniciarSesion(t, (await usuarioCon(t, 'CLIENTE')).email);

    reloj.avanzar(29 * MIN);
    const adminActivo = await renovar(t, admin);
    reloj.avanzar(31 * MIN);
    const adminCaducado = await refrescar(t, adminActivo.cookie).expect(401);
    expect(adminCaducado.body.code).toBe('SESION_INVALIDA');
    expect((adminCaducado.headers['set-cookie'] as unknown as string[])[0]).toMatch(
      /^__Secure-mr_rt=;/,
    );
    await yo(t, adminActivo.accessToken).expect(401);

    // El cliente lleva 60 min sin actividad: sigue dentro de sus 7 días.
    const clienteActivo = await renovar(t, cliente);
    reloj.avanzar(7 * DIA + MIN);
    expect((await refrescar(t, clienteActivo.cookie).expect(401)).body.code).toBe(
      'SESION_INVALIDA',
    );
  });

  it('FR-015 H4-3 un cliente que refresca cada día sigue activo tras 7 días', async () => {
    let movil = await iniciarSesion(t, (await usuarioCon(t, 'CLIENTE')).email);

    for (let dia = 1; dia <= 8; dia++) {
      reloj.avanzar(DIA);
      movil = await renovar(t, movil);
    }

    await yo(t, movil.accessToken).expect(200);
  });

  it('FR-015 a los 30 días se exige login aunque haya actividad', async () => {
    let movil = await iniciarSesion(t, (await usuarioCon(t, 'CLIENTE')).email);
    let maxAgeAnterior = Number.POSITIVE_INFINITY;

    for (let vez = 0; vez < 4; vez++) {
      reloj.avanzar(6 * DIA);
      const respuesta = await refrescar(t, movil.cookie).expect(200);
      movil = { accessToken: respuesta.body.accessToken, cookie: cookieDe(respuesta)! };
      // El Max-Age de la cookie es lo que queda hasta el vencimiento absoluto: siempre baja.
      const maxAge = Number(
        /Max-Age=(\d+)/.exec((respuesta.headers['set-cookie'] as unknown as string[])[0]!)![1],
      );
      expect(maxAge).toBeLessThan(maxAgeAnterior);
      maxAgeAnterior = maxAge;
    }
    reloj.avanzar(6 * DIA + MIN); // 30 días + 1 min desde el login

    expect((await refrescar(t, movil.cookie).expect(401)).body.code).toBe('SESION_INVALIDA');
  });

  it('R3 refresh y logout exigen Origin = APP_WEB_URL (403 ORIGEN_NO_PERMITIDO)', async () => {
    const movil = await iniciarSesion(t, (await usuarioCon(t, 'CLIENTE')).email);

    for (const origen of [null, 'https://sitio-ajeno.com', 'http://localhost:3001']) {
      const r = await refrescar(t, movil.cookie, origen).expect(403);
      expect(r.body.code).toBe('ORIGEN_NO_PERMITIDO');
      const l = await cerrarSesion(t, { cookie: movil.cookie, origen }).expect(403);
      expect(l.body.code).toBe('ORIGEN_NO_PERMITIDO');
    }
    // Nada de lo anterior cerró ni rotó la sesión.
    await renovar(t, movil);
    expect(
      await t.sql`select 1 from audit_log where action = 'ACCESO_DENEGADO' and entity_id like '%/auth/%'`,
    ).toHaveLength(0);
  });

  it('FR-013 logout es idempotente: con cookie o con Bearer revoca la sesión y sin ninguno responde 204', async () => {
    const usuario = await usuarioCon(t, 'REPARTIDOR');
    const conCookie = await iniciarSesion(t, usuario.email);
    const conBearer = await iniciarSesion(t, usuario.email);

    await cerrarSesion(t, { cookie: conCookie.cookie }).expect(204);
    await cerrarSesion(t, { cookie: conCookie.cookie }).expect(204);
    await cerrarSesion(t, { bearer: conBearer.accessToken }).expect(204);
    await cerrarSesion(t).expect(204);

    await yo(t, conBearer.accessToken).expect(401);
    const revocadas = await t.sql`
      select revoke_reason from auth_sessions where user_id = ${usuario.id} and revoked_at is not null`;
    expect(revocadas).toHaveLength(2);
    const logouts =
      await t.sql`select 1 from audit_log where action = 'LOGOUT' and actor_id = ${usuario.id}`;
    expect(logouts).toHaveLength(2);
  });

  it('FR-011 la petición 121 de refresh en 15 min desde la misma IP responde 429', async () => {
    const ip = ipAleatoria();
    for (let i = 0; i < 120; i++) await refrescar(t, undefined, ORIGEN, ip).expect(401);

    const respuesta = await refrescar(t, undefined, ORIGEN, ip).expect(429);
    expect(respuesta.body.code).toBe('DEMASIADAS_PETICIONES');
    expect(Number(respuesta.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('FR-011 la petición 61 de logout en 15 min desde la misma IP responde 429', async () => {
    const ip = ipAleatoria();
    for (let i = 0; i < 60; i++) await cerrarSesion(t, { ip }).expect(204);

    const respuesta = await cerrarSesion(t, { ip }).expect(429);
    expect(respuesta.body.code).toBe('DEMASIADAS_PETICIONES');
  });

  it('R2 reutilizar un refresh rotado fuera del margen revoca la sesión y lo audita', async () => {
    const usuario = await usuarioCon(t, 'CLIENTE');
    const original = await iniciarSesion(t, usuario.email);
    const renovado = await renovar(t, original);

    reloj.avanzar(21_000);
    const robado = await refrescar(t, original.cookie).expect(401);
    expect(robado.body.code).toBe('SESION_INVALIDA');

    // La sesión entera queda cerrada: tampoco sirve el token bueno.
    await refrescar(t, renovado.cookie).expect(401);
    await yo(t, renovado.accessToken).expect(401);
    const [fila] = await t.sql`
      select result, entity_type from audit_log where action = 'REFRESH_REUSO_DETECTADO' and actor_id = ${usuario.id}`;
    expect(fila).toMatchObject({ result: 'RECHAZADO', entity_type: 'SESION' });
  });
});

describe('sesión sin Redis', () => {
  it('Principio V sin Redis el guard valida contra PostgreSQL y el logout es efectivo', async () => {
    const t = await crearAppPrueba({ redisCaido: true, controladores: [RutaProtegida] });
    try {
      const usuario = await crearUsuario(t, { rol: 'CLIENTE' });
      const movil = await iniciarSesion(t, usuario.email);
      await yo(t, movil.accessToken).expect(200);
      const renovado = await renovar(t, movil);

      await cerrarSesion(t, { cookie: renovado.cookie }).expect(204);

      expect((await yo(t, renovado.accessToken).expect(401)).body.code).toBe('SESION_INVALIDA');
      await yo(t, movil.accessToken).expect(401);
    } finally {
      await t.cerrar();
    }
  });
});

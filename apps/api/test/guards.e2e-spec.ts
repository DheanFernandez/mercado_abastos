import { Controller, Get } from '@nestjs/common';
import request from 'supertest';
import {
  SESSION_CACHE,
  type SessionCache,
} from '../src/modules/auth/application/ports/session-cache.js';
import {
  SESIONES_REPOSITORY,
  type SesionesRepository,
} from '../src/modules/auth/application/ports/sesiones.repository.js';
import { Roles } from '../src/modules/auth/presentation/decorators/roles.decorator.js';
import { sesionDe } from './setup/fixtures.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Rutas solo de prueba: una sin decoradores y otra solo para ADMIN.
@Controller('prueba-guards')
class RutasDePrueba {
  @Get('sin-decorador')
  sinDecorador() {
    return { ok: true };
  }

  @Roles('ADMIN')
  @Get('solo-admin')
  soloAdmin() {
    return { ok: true };
  }
}

describe.each([
  { escenario: 'con Redis', redisCaido: false },
  { escenario: 'Principio V sin Redis', redisCaido: true },
])('guards globales ($escenario)', ({ redisCaido }) => {
  let t: AppPrueba;

  beforeAll(async () => {
    t = await crearAppPrueba({ redisCaido, controladores: [RutasDePrueba] });
  });

  beforeEach(async () => {
    await t.limpiar();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('GET /health y GET /health/ready siguen siendo públicos', async () => {
    await request(t.http).get('/health').expect(200, { status: 'ok' });
    // Sin Redis, /health/ready responde 503 por la dependencia, no 401 por el guard.
    const ready = await request(t.http)
      .get('/health/ready')
      .expect(redisCaido ? 503 : 200);
    expect(ready.body.checks.database.status).toBe('ok');
  });

  it('FR-030 una ruta sin @Publico ni @Roles responde 401 sin sesión y 403 con sesión', async () => {
    const sinSesion = await request(t.http).get('/api/v1/prueba-guards/sin-decorador').expect(401);
    expect(sinSesion.body).toMatchObject({ statusCode: 401, code: 'NO_AUTENTICADO' });

    const { token } = await sesionDe(t, 'ADMIN');
    const conSesion = await request(t.http)
      .get('/api/v1/prueba-guards/sin-decorador')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(conSesion.body).toEqual({
      statusCode: 403,
      code: 'ACCESO_DENEGADO',
      message: expect.any(String),
    });
  });

  it('FR-030 un rol no permitido recibe 403 y el permitido 200', async () => {
    const cliente = await sesionDe(t, 'CLIENTE');
    const admin = await sesionDe(t, 'ADMIN');

    await request(t.http)
      .get('/api/v1/prueba-guards/solo-admin')
      .set('Authorization', `Bearer ${cliente.token}`)
      .expect(403);
    await request(t.http)
      .get('/api/v1/prueba-guards/solo-admin')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200, { ok: true });
  });

  it('FR-016 una sesión revocada responde 401 SESION_INVALIDA en la siguiente petición', async () => {
    const admin = await sesionDe(t, 'ADMIN');
    const ruta = () =>
      request(t.http)
        .get('/api/v1/prueba-guards/solo-admin')
        .set('Authorization', `Bearer ${admin.token}`);
    await ruta().expect(200);

    const sesiones = t.app.get<SesionesRepository>(SESIONES_REPOSITORY);
    await sesiones.revocar(admin.sesionId, 'LOGOUT', new Date());
    await t.app.get<SessionCache>(SESSION_CACHE).borrar([admin.sesionId]);

    const respuesta = await ruta().expect(401);
    expect(respuesta.body.code).toBe('SESION_INVALIDA');
  });

  it('Principio V cada petición autenticada responde en menos de 1 s', async () => {
    const admin = await sesionDe(t, 'ADMIN');
    const inicio = performance.now();
    await request(t.http)
      .get('/api/v1/prueba-guards/solo-admin')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(performance.now() - inicio).toBeLessThan(1000);
  });
});

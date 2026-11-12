import request from 'supertest';
import { CONTRASENA, crearUsuario } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { testEnv } from './setup/test-env.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const API = '/api/v1';

const cookieDe = (respuesta: request.Response) =>
  ((respuesta.headers['set-cookie'] as unknown as string[] | undefined) ?? [])
    .map((c) => c.split(';')[0]!)
    .find((c) => c.startsWith('__Secure-mr_rt='));

describe('refresh concurrente', () => {
  let t: AppPrueba;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  const refrescar = (cookie: string) =>
    request(t.http)
      .post(`${API}/auth/refresh`)
      .set(desdeIp(ipAleatoria()))
      .set('Origin', testEnv.APP_WEB_URL)
      .set('Cookie', cookie);

  it('R2 dos refresh simultáneos con el mismo token: uno 200, el otro 401 REFRESH_ROTADO, y la sesión no se revoca', async () => {
    const usuario = await crearUsuario(t);
    const login = await request(t.http)
      .post(`${API}/auth/login`)
      .set(desdeIp(ipAleatoria()))
      .send({ email: usuario.email, password: CONTRASENA })
      .expect(200);
    const cookie = cookieDe(login)!;

    const respuestas = await Promise.all([refrescar(cookie), refrescar(cookie)]);

    expect(respuestas.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 401]);
    const ganador = respuestas.find((r) => r.status === 200)!;
    const perdedor = respuestas.find((r) => r.status === 401)!;
    expect(perdedor.body.code).toBe('REFRESH_ROTADO');
    // REFRESH_ROTADO no borra la cookie: la otra pestaña acaba de recibir la buena.
    expect(perdedor.headers['set-cookie']).toBeUndefined();

    const [sesion] =
      await t.sql`select revoked_at from auth_sessions where user_id = ${usuario.id}`;
    expect(sesion!.revoked_at).toBeNull();
    const vigentes = await t.sql`
      select 1 from auth_refresh_tokens r join auth_sessions s on s.id = r.session_id
      where s.user_id = ${usuario.id} and r.rotated_at is null`;
    expect(vigentes).toHaveLength(1);

    // El token nuevo sigue funcionando.
    await refrescar(cookieDe(ganador)!).expect(200);
  });
});

import request from 'supertest';
import { esperarToken } from './setup/activacion.js';
import {
  CONTRASENA,
  crearUsuario,
  emailUnico,
  sesionDe,
  type SesionDePrueba,
} from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { testEnv } from './setup/test-env.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const API = '/api/v1';
const MOTIVO = 'Incidencia grave con un pedido';

const cookieDe = (respuesta: request.Response) =>
  ((respuesta.headers['set-cookie'] as unknown as string[] | undefined) ?? [])
    .map((c) => c.split(';')[0]!)
    .find((c) => c.startsWith('__Secure-mr_rt='))!;

describe('suspensión y reactivación de cuentas (H6)', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
  });

  afterAll(async () => {
    await t.cerrar();
  });

  const suspender = (
    id: string,
    cuerpo: Record<string, unknown> = { reason: MOTIVO },
    como = admin,
  ) => request(t.http).post(`${API}/users/${id}/suspension`).set(como.auth).send(cuerpo);
  const reactivar = (id: string, cuerpo: Record<string, unknown> = { reason: 'Se aclaró todo' }) =>
    request(t.http).post(`${API}/users/${id}/reactivation`).set(admin.auth).send(cuerpo);
  const login = (email: string, password = CONTRASENA) =>
    request(t.http).post(`${API}/auth/login`).set(desdeIp(ipAleatoria())).send({ email, password });

  it('FR-016 SC-005 H6-1 tras la suspensión la siguiente petición del usuario recibe 401', async () => {
    const repartidor = await sesionDe(t, 'REPARTIDOR');
    // Con sesión válida pero sin permiso: 403 (y la sesión queda marcada en Redis).
    await request(t.http).get(`${API}/users`).set(repartidor.auth).expect(403);

    const respuesta = await suspender(repartidor.usuario.id).expect(200);

    expect(respuesta.body).toMatchObject({ id: repartidor.usuario.id, status: 'SUSPENDIDA' });
    const despues = await request(t.http).get(`${API}/users`).set(repartidor.auth).expect(401);
    expect(despues.body.code).toBe('SESION_INVALIDA');
    const [sesion] = await t.sql`
      select revoke_reason from auth_sessions where id = ${repartidor.sesionId}`;
    expect(sesion!.revoke_reason).toBe('SUSPENSION');
  });

  it('FR-016 un suspendido no puede refrescar su sesión', async () => {
    const usuario = await crearUsuario(t, { rol: 'REPARTIDOR' });
    const sesion = await login(usuario.email).expect(200);

    await suspender(usuario.id).expect(200);

    const refresh = await request(t.http)
      .post(`${API}/auth/refresh`)
      .set(desdeIp(ipAleatoria()))
      .set('Origin', testEnv.APP_WEB_URL)
      .set('Cookie', cookieDe(sesion))
      .expect(401);
    expect(refresh.body.code).toBe('SESION_INVALIDA');
  });

  it('FR-012 H6-2 un suspendido con la contraseña correcta recibe CUENTA_SUSPENDIDA; con una incorrecta, CREDENCIALES_INVALIDAS', async () => {
    const usuario = await crearUsuario(t, { rol: 'COMERCIANTE' });
    await suspender(usuario.id).expect(200);

    const correcta = await login(usuario.email).expect(403);
    expect(correcta.body.code).toBe('CUENTA_SUSPENDIDA');
    const incorrecta = await login(usuario.email, 'otra-clave-123').expect(401);
    expect(incorrecta.body.code).toBe('CREDENCIALES_INVALIDAS');
  });

  it('FR-026 H6-3 sin motivo responde 400', async () => {
    const usuario = await crearUsuario(t, { rol: 'REPARTIDOR' });

    for (const cuerpo of [{}, { reason: '   ' }, { reason: 'abcd' }, { reason: 'x'.repeat(501) }]) {
      const respuesta = await suspender(usuario.id, cuerpo).expect(400);
      expect(respuesta.body).toMatchObject({
        code: 'VALIDACION',
        details: { campos: [{ campo: 'reason', mensaje: expect.any(String) }] },
      });
    }
    await suspender(usuario.id).expect(200);
    const sinMotivo = await reactivar(usuario.id, {}).expect(400);
    expect(sinMotivo.body.code).toBe('VALIDACION');

    const [fila] = await t.sql`select status from users where id = ${usuario.id}`;
    expect(fila!.status).toBe('SUSPENDIDA');
  });

  it('FR-026 H6-4 suspenderse a sí mismo responde OPERACION_NO_PERMITIDA', async () => {
    const respuesta = await suspender(admin.usuario.id).expect(409);

    expect(respuesta.body.code).toBe('OPERACION_NO_PERMITIDA');
    await request(t.http).get(`${API}/users`).set(admin.auth).expect(200);
  });

  it('H6-5 reactivar con motivo permite iniciar sesión con la contraseña de siempre', async () => {
    const usuario = await crearUsuario(t, { rol: 'REPARTIDOR' });
    await suspender(usuario.id).expect(200);

    const respuesta = await reactivar(usuario.id).expect(200);

    expect(respuesta.body).toMatchObject({ id: usuario.id, status: 'ACTIVA' });
    await login(usuario.email).expect(200);

    const detalle = await request(t.http)
      .get(`${API}/users/${usuario.id}`)
      .set(admin.auth)
      .expect(200);
    expect(detalle.body.historialEstado).toEqual([
      { accion: 'SUSPENDER', motivo: MOTIVO, adminId: admin.usuario.id, fecha: expect.any(String) },
      {
        accion: 'REACTIVAR',
        motivo: 'Se aclaró todo',
        adminId: admin.usuario.id,
        fecha: expect.any(String),
      },
    ]);
    const auditoria = await t.sql`
      select action, actor_id, details from audit_log
      where entity_id = ${usuario.id} and action in ('CUENTA_SUSPENDIDA', 'CUENTA_REACTIVADA')
      order by id`;
    expect(auditoria).toEqual([
      {
        action: 'CUENTA_SUSPENDIDA',
        actor_id: admin.usuario.id,
        details: { motivo: MOTIVO, sesionesCerradas: 0 },
      },
      {
        action: 'CUENTA_REACTIVADA',
        actor_id: admin.usuario.id,
        details: { motivo: 'Se aclaró todo', estadoNuevo: 'ACTIVA' },
      },
    ]);
  });

  it('un admin puede suspender a otro admin', async () => {
    const otro = await sesionDe(t, 'ADMIN');

    await suspender(otro.usuario.id).expect(200);

    await request(t.http).get(`${API}/users`).set(otro.auth).expect(401);
  });

  it('FR-027 el enlace de activación de una cuenta pendiente suspendida deja de servir', async () => {
    const email = emailUnico('pendiente');
    const { body: creado } = await request(t.http)
      .post(`${API}/users`)
      .set(admin.auth)
      .send({ name: 'Rosa Quispe', email, phone: '987654321', role: 'REPARTIDOR' })
      .expect(201);
    const token = await esperarToken(t, email);
    const activar = (valor: string) =>
      request(t.http)
        .post(`${API}/auth/activate`)
        .set(desdeIp(ipAleatoria()))
        .send({ token: valor, password: 'clave-nueva-123' });

    await suspender(creado.id).expect(200);
    expect((await activar(token).expect(400)).body.code).toBe('TOKEN_INVALIDO');

    // Reactivada sin contraseña vuelve a PENDIENTE_ACTIVACION, y el enlace viejo sigue sin servir.
    const reactivada = await reactivar(creado.id).expect(200);
    expect(reactivada.body.status).toBe('PENDIENTE_ACTIVACION');
    expect((await activar(token).expect(400)).body.code).toBe('TOKEN_INVALIDO');
    const [enlace] = await t.sql`
      select invalidated_at from auth_one_time_tokens where user_id = ${creado.id}`;
    expect(enlace!.invalidated_at).not.toBeNull();

    // El admin reenvía uno nuevo y ese sí funciona.
    await request(t.http)
      .post(`${API}/users/${creado.id}/activation-link`)
      .set(admin.auth)
      .expect(202);
    await activar(await esperarToken(t, email, token)).expect(200);
  });

  it('VIII suspender una cuenta ya suspendida responde TRANSICION_INVALIDA', async () => {
    const usuario = await crearUsuario(t, { rol: 'COMERCIANTE', estado: 'SUSPENDIDA' });

    const respuesta = await suspender(usuario.id).expect(409);

    expect(respuesta.body.code).toBe('TRANSICION_INVALIDA');
    const activa = await crearUsuario(t, { rol: 'COMERCIANTE' });
    expect((await reactivar(activa.id).expect(409)).body.code).toBe('TRANSICION_INVALIDA');
  });

  it('FR-026 un usuario inexistente responde 404', async () => {
    const respuesta = await suspender('00000000-0000-4000-8000-000000000000').expect(404);
    expect(respuesta.body.code).toBe('NO_ENCONTRADO');
  });
});

describe('suspensiones simultáneas entre admins (FR-026)', () => {
  let t: AppPrueba;

  beforeAll(async () => {
    t = await crearAppPrueba();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-026 si los dos únicos admins se suspenden mutuamente a la vez, solo se aplica una y queda un admin activo', async () => {
    for (let ronda = 0; ronda < 5; ronda++) {
      await t.limpiar();
      const [a, b] = await Promise.all([sesionDe(t, 'ADMIN'), sesionDe(t, 'ADMIN')]);
      const suspender = (como: SesionDePrueba, objetivo: SesionDePrueba) =>
        request(t.http)
          .post(`${API}/users/${objetivo.usuario.id}/suspension`)
          .set(como.auth)
          .send({ reason: MOTIVO });

      const respuestas = await Promise.all([suspender(a, b), suspender(b, a)]);

      const estados = respuestas.map((r) => r.status).sort();
      // Una se aplica (200). La otra o llega con su sesión ya revocada (401) o la rechaza el
      // recuento de admins activos (409 OPERACION_NO_PERMITIDA).
      expect(
        estados.filter((s) => s === 200),
        `ronda ${ronda}: ${estados}`,
      ).toHaveLength(1);
      const rechazo = respuestas.find((r) => r.status !== 200)!;
      expect(['SESION_INVALIDA', 'OPERACION_NO_PERMITIDA']).toContain(rechazo.body.code);
      const [{ n }] = (await t.sql`
        select count(*)::int as n from users where role = 'ADMIN' and status = 'ACTIVA'`) as [
        { n: number },
      ];
      expect(n, `ronda ${ronda}`).toBe(1);
    }
  });
});

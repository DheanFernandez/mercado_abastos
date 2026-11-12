import request from 'supertest';
import { CONTRASENA, sesionDe } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const ME = '/api/v1/me';
const NUEVA = 'clave-nueva-de-prueba-1';

const login = (t: AppPrueba, email: string, password: string) =>
  request(t.http).post('/api/v1/auth/login').set(desdeIp(ipAleatoria())).send({ email, password });
const cambiarClave = (t: AppPrueba, auth: { Authorization: string }, cuerpo: object) =>
  request(t.http).post(`${ME}/password`).set(auth).send(cuerpo);

const auditoriaDe = (t: AppPrueba, accion: string, entidadId: string) =>
  t.sql<{ result: string; actor_id: string | null; details: Record<string, unknown> }[]>`
    select result, actor_id, details from audit_log
    where action = ${accion} and entity_id = ${entidadId} order by id`;

describe('perfil y cambio de contraseña (H8)', () => {
  let t: AppPrueba;

  beforeAll(async () => {
    t = await crearAppPrueba();
  });

  beforeEach(async () => {
    await t.limpiar();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-028 H8-1 GET /me devuelve el perfil de la sesión, sin contraseña, y cada usuario solo ve el suyo', async () => {
    const ana = await sesionDe(t, 'CLIENTE');
    const luis = await sesionDe(t, 'COMERCIANTE');

    const deAna = await request(t.http).get(ME).set(ana.auth).expect(200);
    const deLuis = await request(t.http).get(ME).set(luis.auth).expect(200);

    expect(deAna.body).toMatchObject({
      id: ana.usuario.id,
      email: ana.usuario.email,
      role: 'CLIENTE',
    });
    expect(deLuis.body).toMatchObject({ id: luis.usuario.id, role: 'COMERCIANTE' });
    expect(JSON.stringify(deAna.body)).not.toMatch(/password|argon2/i);
    // No existe ninguna ruta para el perfil de otro usuario: /me/{id} no está publicado.
    await request(t.http).get(`${ME}/${luis.usuario.id}`).set(ana.auth).expect(404);
  });

  it('FR-028 H8-2 los cambios de nombre y teléfono se conservan y se auditan; los de uno no tocan a otro', async () => {
    const ana = await sesionDe(t, 'CLIENTE');
    const luis = await sesionDe(t, 'CLIENTE');

    const editado = await request(t.http)
      .patch(ME)
      .set(ana.auth)
      .send({ name: 'Ana Torres', phone: '912345678' })
      .expect(200);

    expect(editado.body).toMatchObject({ name: 'Ana Torres', phone: '912345678' });
    const otraVez = await request(t.http).get(ME).set(ana.auth).expect(200);
    expect(otraVez.body).toMatchObject({ name: 'Ana Torres', phone: '912345678' });
    const deLuis = await request(t.http).get(ME).set(luis.auth).expect(200);
    expect(deLuis.body).toMatchObject({ name: luis.usuario.nombre, phone: luis.usuario.telefono });
    // RB-12: el propio usuario es el actor.
    expect(await auditoriaDe(t, 'USUARIO_CORREGIDO', ana.usuario.id)).toEqual([
      {
        result: 'OK',
        actor_id: ana.usuario.id,
        details: {
          cambios: {
            name: { antes: ana.usuario.nombre, despues: 'Ana Torres' },
            phone: { antes: ana.usuario.telefono, despues: '912345678' },
          },
        },
      },
    ]);
  });

  it('FR-028 H8-3 enviar email, rol o id en PATCH /me responde 400 VALIDACION y no cambia nada', async () => {
    const ana = await sesionDe(t, 'CLIENTE');

    for (const cuerpo of [
      { email: 'otro@mail.com' },
      { role: 'ADMIN' },
      { id: 'otro-id' },
      { name: 'Ana Torres', email: 'otro@mail.com' },
    ]) {
      const respuesta = await request(t.http).patch(ME).set(ana.auth).send(cuerpo).expect(400);
      expect(respuesta.body.code, JSON.stringify(cuerpo)).toBe('VALIDACION');
    }

    const perfil = await request(t.http).get(ME).set(ana.auth).expect(200);
    expect(perfil.body).toMatchObject({
      name: ana.usuario.nombre,
      email: ana.usuario.email,
      role: 'CLIENTE',
    });
  });

  it('FR-029 H8-4 la contraseña nueva funciona, la anterior no, la sesión actual sigue y las demás se cierran', async () => {
    const ana = await sesionDe(t, 'CLIENTE');
    const otroDispositivo = await login(t, ana.usuario.email, CONTRASENA).expect(200);
    const otroAuth = { Authorization: `Bearer ${otroDispositivo.body.accessToken}` };
    await request(t.http).get(ME).set(otroAuth).expect(200);

    await cambiarClave(t, ana.auth, { currentPassword: CONTRASENA, newPassword: NUEVA }).expect(
      204,
    );

    // La sesión desde la que se cambió sigue; la del otro dispositivo se cerró al instante.
    await request(t.http).get(ME).set(ana.auth).expect(200);
    const cerrada = await request(t.http).get(ME).set(otroAuth);
    expect(cerrada.status).toBe(401);
    expect(cerrada.body.code).toBe('SESION_INVALIDA');
    const [sesion] = await t.sql`
      select revoke_reason from auth_sessions where user_id = ${ana.usuario.id} and revoked_at is not null`;
    expect(sesion!.revoke_reason).toBe('CAMBIO_CONTRASENA');
    await login(t, ana.usuario.email, CONTRASENA).expect(401);
    await login(t, ana.usuario.email, NUEVA).expect(200);
    // RB-12: se audita sin ninguna de las dos contraseñas.
    expect(await auditoriaDe(t, 'CONTRASENA_CAMBIADA', ana.usuario.id)).toEqual([
      { result: 'OK', actor_id: ana.usuario.id, details: { sesionesCerradas: 1 } },
    ]);
    const filas = await t.sql`select details::text as d from audit_log`;
    expect(JSON.stringify(filas)).not.toContain(NUEVA);
    expect(JSON.stringify(filas)).not.toContain(CONTRASENA);
  });

  it('FR-029 H8-5 con la contraseña actual incorrecta responde 400, no cambia nada y tras 5 fallos /me/password y el login responden 429', async () => {
    const ana = await sesionDe(t, 'CLIENTE');

    for (let i = 0; i < 5; i++) {
      const respuesta = await cambiarClave(t, ana.auth, {
        currentPassword: 'incorrecta-123',
        newPassword: NUEVA,
      }).expect(400);
      expect(respuesta.body.code).toBe('CONTRASENA_ACTUAL_INCORRECTA');
    }

    const bloqueada = await cambiarClave(t, ana.auth, {
      currentPassword: CONTRASENA,
      newPassword: NUEVA,
    }).expect(429);
    expect(bloqueada.body.code).toBe('CUENTA_BLOQUEADA_TEMPORALMENTE');
    expect(Number(bloqueada.headers['retry-after'])).toBeGreaterThan(0);
    const login429 = await login(t, ana.usuario.email, CONTRASENA).expect(429);
    expect(login429.body.code).toBe('CUENTA_BLOQUEADA_TEMPORALMENTE');
    // La contraseña de siempre sigue siendo la misma y los 5 intentos quedaron auditados.
    const rechazos = await t.sql`
      select 1 from audit_log
      where action = 'CONTRASENA_CAMBIADA' and result = 'RECHAZADO' and entity_id = ${ana.usuario.email}`;
    expect(rechazos).toHaveLength(5);
  });

  it('FR-029 la validación exige contraseña actual y una nueva válida (400 VALIDACION)', async () => {
    const ana = await sesionDe(t, 'CLIENTE');

    for (const cuerpo of [
      { newPassword: NUEVA },
      { currentPassword: CONTRASENA },
      { currentPassword: CONTRASENA, newPassword: 'corta' },
    ]) {
      const respuesta = await cambiarClave(t, ana.auth, cuerpo).expect(400);
      expect(respuesta.body.code, JSON.stringify(cuerpo)).toBe('VALIDACION');
    }
  });

  it('FR-030 sin sesión y con la sesión de una cuenta suspendida, /me responde 401', async () => {
    const suspendida = await sesionDe(t, 'CLIENTE', { estado: 'SUSPENDIDA' });

    await request(t.http).get(ME).expect(401);
    await request(t.http).patch(ME).send({ name: 'Ana Torres' }).expect(401);
    await cambiarClave(t, {} as never, { currentPassword: CONTRASENA, newPassword: NUEVA }).expect(
      401,
    );
    await request(t.http).get(ME).set(suspendida.auth).expect(401);
  });
});

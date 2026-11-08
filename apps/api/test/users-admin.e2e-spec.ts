import { createHash } from 'node:crypto';
import request from 'supertest';
import { crearUsuario, emailUnico, sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { esperarToken } from './setup/activacion.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const USERS = '/api/v1/users';
const sha256 = (texto: string) => createHash('sha256').update(texto).digest('hex');

describe('alta y gestión de usuarios por el admin (H5)', () => {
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

  const alta = (cuerpo: Record<string, unknown>) =>
    request(t.http).post(USERS).set(admin.auth).send(cuerpo);
  const datosAlta = (email = emailUnico('alta')) => ({
    name: 'Rosa Quispe',
    email,
    phone: '987 654 321',
    role: 'COMERCIANTE',
  });
  const activar = (token: string, password = 'clave-nueva-123') =>
    request(t.http)
      .post('/api/v1/auth/activate')
      .set(desdeIp(ipAleatoria()))
      .send({ token, password });

  it('FR-021 H5-3 POST /users crea PENDIENTE_ACTIVACION y el correo llega con /activar#t=', async () => {
    const email = emailUnico('alta');

    const respuesta = await alta({ ...datosAlta(), email: ` ${email.toUpperCase()} ` }).expect(201);

    expect(respuesta.body).toEqual({
      id: expect.any(String),
      name: 'Rosa Quispe',
      email,
      phone: '987654321',
      role: 'COMERCIANTE',
      status: 'PENDIENTE_ACTIVACION',
      createdAt: expect.any(String),
      activatedAt: null,
    });
    const id = respuesta.body.id as string;
    const [fila] = await t.sql`
      select password_hash, created_via, created_by from users where id = ${id}`;
    expect(fila).toEqual({
      password_hash: null,
      created_via: 'ADMIN',
      created_by: admin.usuario.id,
    });

    const token = await esperarToken(t, email);
    const [enlace] = await t.sql`
      select token_hash, purpose, sent_to, extract(epoch from expires_at - created_at)::int as validez
      from auth_one_time_tokens where user_id = ${id}`;
    expect(enlace).toEqual({
      token_hash: sha256(token),
      purpose: 'ACTIVACION',
      sent_to: email,
      validez: 72 * 3600,
    });

    const auditoria = await t.sql`
      select action, actor_id, details from audit_log where entity_id = ${id} order by id`;
    expect(auditoria).toEqual([
      {
        action: 'USUARIO_CREADO',
        actor_id: admin.usuario.id,
        details: { rol: 'COMERCIANTE', via: 'admin' },
      },
      {
        action: 'ACTIVACION_ENVIADA',
        actor_id: admin.usuario.id,
        details: { correo: 'ENCOLADO', enviadoA: email },
      },
    ]);
  });

  it('FR-022 H5-4 rol CLIENTE o email en uso se rechazan', async () => {
    const cliente = await alta({ ...datosAlta(), role: 'CLIENTE' }).expect(400);
    expect(cliente.body).toMatchObject({
      code: 'VALIDACION',
      details: { campos: [{ campo: 'role', mensaje: expect.any(String) }] },
    });

    const existente = await crearUsuario(t, { rol: 'REPARTIDOR' });
    const repetido = await alta(datosAlta(existente.email.toUpperCase())).expect(409);
    expect(repetido.body.code).toBe('EMAIL_EN_USO');

    const [{ n }] = (await t.sql`
      select count(*)::int as n from users where email = ${existente.email}`) as [{ n: number }];
    expect(n).toBe(1);
  });

  it('FR-021 un campo password enviado en POST /users se rechaza con 400 VALIDACION y la cuenta no se crea', async () => {
    const email = emailUnico('con-clave');

    const respuesta = await alta({ ...datosAlta(email), password: 'clave-del-admin' }).expect(400);

    expect(respuesta.body).toMatchObject({
      code: 'VALIDACION',
      details: { campos: [{ campo: 'password', mensaje: expect.any(String) }] },
    });
    expect(await t.sql`select id from users where email = ${email}`).toHaveLength(0);
  });

  it('FR-025a H5-10 corregir el email de un pendiente envía un enlace nuevo y el viejo deja de servir', async () => {
    const malEscrito = emailUnico('mal');
    const { body: creado } = await alta(datosAlta(malEscrito)).expect(201);
    const tokenViejo = await esperarToken(t, malEscrito);
    const corregido = emailUnico('bien');

    const respuesta = await request(t.http)
      .patch(`${USERS}/${creado.id}`)
      .set(admin.auth)
      .send({ email: corregido })
      .expect(200);

    expect(respuesta.body).toMatchObject({ email: corregido, status: 'PENDIENTE_ACTIVACION' });
    const tokenNuevo = await esperarToken(t, corregido);
    expect(tokenNuevo).not.toBe(tokenViejo);
    expect((await activar(tokenViejo).expect(400)).body.code).toBe('TOKEN_INVALIDO');

    // El email anterior queda libre.
    await alta(datosAlta(malEscrito)).expect(201);

    const [auditoria] = await t.sql`
      select details from audit_log where action = 'USUARIO_CORREGIDO' and entity_id = ${creado.id}`;
    expect(auditoria!.details).toEqual({
      cambios: { email: { antes: malEscrito, despues: corregido } },
    });

    const activada = await activar(tokenNuevo).expect(200);
    expect(activada.body.user).toMatchObject({ email: corregido, status: 'ACTIVA' });
  });

  it('FR-025a H5-11 corregir el email de una cuenta activa responde EMAIL_NO_EDITABLE; nombre y teléfono sí cambian', async () => {
    for (const estado of ['ACTIVA', 'SUSPENDIDA'] as const) {
      const usuario = await crearUsuario(t, { rol: 'REPARTIDOR', estado });
      const corregir = (cuerpo: Record<string, unknown>) =>
        request(t.http).patch(`${USERS}/${usuario.id}`).set(admin.auth).send(cuerpo);

      const rechazo = await corregir({ email: emailUnico('otro'), name: 'Otro Nombre' }).expect(
        409,
      );
      expect(rechazo.body.code, estado).toBe('EMAIL_NO_EDITABLE');
      const [sinCambios] = await t.sql`select name, email from users where id = ${usuario.id}`;
      expect(sinCambios).toEqual({ name: usuario.nombre, email: usuario.email });

      const respuesta = await corregir({ name: 'Rosa Quispe', phone: '912 345 678' }).expect(200);
      expect(respuesta.body).toMatchObject({
        name: 'Rosa Quispe',
        phone: '912345678',
        email: usuario.email,
        status: estado,
      });
      const [auditoria] = await t.sql`
        select actor_id, details from audit_log
        where action = 'USUARIO_CORREGIDO' and entity_id = ${usuario.id}`;
      expect(auditoria).toEqual({
        actor_id: admin.usuario.id,
        details: {
          cambios: {
            name: { antes: usuario.nombre, despues: 'Rosa Quispe' },
            phone: { antes: usuario.telefono, despues: '912345678' },
          },
        },
      });
    }
  });

  it('FR-025a el teléfono no es único y un usuario inexistente responde 404', async () => {
    const usuario = await crearUsuario(t, { rol: 'COMERCIANTE' });
    const otro = await crearUsuario(t, { rol: 'REPARTIDOR' });

    await request(t.http)
      .patch(`${USERS}/${usuario.id}`)
      .set(admin.auth)
      .send({ phone: '955555555' })
      .expect(200);
    await request(t.http)
      .patch(`${USERS}/${otro.id}`)
      .set(admin.auth)
      .send({ phone: '955555555' })
      .expect(200);

    const respuesta = await request(t.http)
      .patch(`${USERS}/00000000-0000-4000-8000-000000000000`)
      .set(admin.auth)
      .send({ name: 'Nadie' })
      .expect(404);
    expect(respuesta.body.code).toBe('NO_ENCONTRADO');
  });

  it('FR-024 H5-8 cambiar el rol aplica, cierra las sesiones del usuario (su token recibe 401) y audita', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    // Con sesión válida pero sin permiso: 403.
    await request(t.http).get(USERS).set(comerciante.auth).expect(403);

    const respuesta = await request(t.http)
      .put(`${USERS}/${comerciante.usuario.id}/role`)
      .set(admin.auth)
      .send({ role: 'REPARTIDOR' })
      .expect(200);

    expect(respuesta.body).toMatchObject({ id: comerciante.usuario.id, role: 'REPARTIDOR' });
    // La sesión quedó cerrada: ahora es 401, no 403.
    const despues = await request(t.http).get(USERS).set(comerciante.auth).expect(401);
    expect(despues.body.code).toBe('SESION_INVALIDA');
    const [sesion] = await t.sql`
      select revoke_reason from auth_sessions where id = ${comerciante.sesionId}`;
    expect(sesion!.revoke_reason).toBe('CAMBIO_ROL');
    const [auditoria] = await t.sql`
      select actor_id, details from audit_log
      where action = 'ROL_CAMBIADO' and entity_id = ${comerciante.usuario.id}`;
    expect(auditoria).toEqual({
      actor_id: admin.usuario.id,
      details: { rolAnterior: 'COMERCIANTE', rolNuevo: 'REPARTIDOR', sesionesCerradas: 1 },
    });
  });

  it('FR-024 H5-9 cambiar el rol de un cliente o a cliente se rechaza', async () => {
    const cliente = await crearUsuario(t, { rol: 'CLIENTE' });
    const desdeCliente = await request(t.http)
      .put(`${USERS}/${cliente.id}/role`)
      .set(admin.auth)
      .send({ role: 'ADMIN' })
      .expect(409);
    expect(desdeCliente.body.code).toBe('OPERACION_NO_PERMITIDA');

    const repartidor = await crearUsuario(t, { rol: 'REPARTIDOR' });
    const haciaCliente = await request(t.http)
      .put(`${USERS}/${repartidor.id}/role`)
      .set(admin.auth)
      .send({ role: 'CLIENTE' })
      .expect(400);
    expect(haciaCliente.body.code).toBe('VALIDACION');

    const roles = await t.sql`
      select role from users where id in ${t.sql([cliente.id, repartidor.id])} order by role`;
    expect(roles.map((f) => f.role)).toEqual(['CLIENTE', 'REPARTIDOR']);
  });

  it('FR-024 un admin no puede cambiar su propio rol (OPERACION_NO_PERMITIDA)', async () => {
    const respuesta = await request(t.http)
      .put(`${USERS}/${admin.usuario.id}/role`)
      .set(admin.auth)
      .send({ role: 'COMERCIANTE' })
      .expect(409);

    expect(respuesta.body.code).toBe('OPERACION_NO_PERMITIDA');
    // Su sesión sigue funcionando.
    await request(t.http).get(USERS).set(admin.auth).expect(200);
  });

  it('FR-021a POST /users/{id}/activation-link reenvía (202) y en una cuenta activa responde TRANSICION_INVALIDA', async () => {
    const email = emailUnico('reenvio');
    const { body: creado } = await alta(datosAlta(email)).expect(201);
    const primero = await esperarToken(t, email);

    const respuesta = await request(t.http)
      .post(`${USERS}/${creado.id}/activation-link`)
      .set(admin.auth)
      .expect(202);

    expect(respuesta.body).toEqual({ message: expect.any(String) });
    const segundo = await esperarToken(t, email, primero);
    expect(segundo).not.toBe(primero);
    const [auditoria] = await t.sql`
      select details from audit_log where action = 'ACTIVACION_REENVIADA' and entity_id = ${creado.id}`;
    expect(auditoria!.details).toEqual({ correo: 'ENCOLADO', enviadoA: email });

    const activa = await crearUsuario(t, { rol: 'COMERCIANTE' });
    const rechazo = await request(t.http)
      .post(`${USERS}/${activa.id}/activation-link`)
      .set(admin.auth)
      .expect(409);
    expect(rechazo.body.code).toBe('TRANSICION_INVALIDA');
  });
});

describe('cambios de rol simultáneos entre admins (FR-024, research R11b)', () => {
  let t: AppPrueba;

  beforeAll(async () => {
    t = await crearAppPrueba();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  const degradar = (como: SesionDePrueba, objetivo: SesionDePrueba, role: string) =>
    request(t.http).put(`${USERS}/${objetivo.usuario.id}/role`).set(como.auth).send({ role });
  const suspender = (como: SesionDePrueba, objetivo: SesionDePrueba) =>
    request(t.http)
      .post(`${USERS}/${objetivo.usuario.id}/suspension`)
      .set(como.auth)
      .send({ reason: 'Incidencia grave con un pedido' });
  const adminsActivos = async () => {
    const [{ n }] = (await t.sql`
      select count(*)::int as n from users where role = 'ADMIN' and status = 'ACTIVA'`) as [
      { n: number },
    ];
    return n;
  };

  /** Una de las dos se aplica (200); la otra llega con la sesión ya revocada (401) o la rechaza el recuento (409). */
  function comprobarUnaAplicada(respuestas: request.Response[], ronda: number) {
    const estados = respuestas.map((r) => r.status).sort((x, y) => x - y);
    expect(
      estados.filter((s) => s === 200),
      `ronda ${ronda}: ${estados.join(', ')}`,
    ).toHaveLength(1);
    const rechazo = respuestas.find((r) => r.status !== 200)!;
    expect(['SESION_INVALIDA', 'OPERACION_NO_PERMITIDA'], `ronda ${ronda}`).toContain(
      rechazo.body.code,
    );
  }

  it('FR-024 H5-12 si los dos únicos admins se degradan mutuamente a la vez, solo se aplica uno y queda un admin activo', async () => {
    for (let ronda = 0; ronda < 5; ronda++) {
      await t.limpiar();
      const [a, b] = await Promise.all([sesionDe(t, 'ADMIN'), sesionDe(t, 'ADMIN')]);

      const respuestas = await Promise.all([
        degradar(a, b, 'COMERCIANTE'),
        degradar(b, a, ronda % 2 === 0 ? 'REPARTIDOR' : 'COMERCIANTE'),
      ]);

      comprobarUnaAplicada(respuestas, ronda);
      expect(await adminsActivos(), `ronda ${ronda}`).toBe(1);
      // Solo el cambio aplicado queda auditado.
      const [{ n }] = (await t.sql`
        select count(*)::int as n from audit_log
        where action = 'ROL_CAMBIADO' and entity_id in (${a.usuario.id}, ${b.usuario.id})`) as [
        { n: number },
      ];
      expect(n, `ronda ${ronda}`).toBe(1);
    }
  });

  it('FR-024 FR-026 si un admin suspende al otro mientras este lo degrada, queda un admin activo', async () => {
    for (let ronda = 0; ronda < 5; ronda++) {
      await t.limpiar();
      const [a, b] = await Promise.all([sesionDe(t, 'ADMIN'), sesionDe(t, 'ADMIN')]);

      const respuestas = await Promise.all([suspender(a, b), degradar(b, a, 'COMERCIANTE')]);

      comprobarUnaAplicada(respuestas, ronda);
      expect(await adminsActivos(), `ronda ${ronda}`).toBe(1);
    }
  });
});

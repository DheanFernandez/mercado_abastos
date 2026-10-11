import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { crearUsuario, sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

describe('GET /api/v1/users y /users/{id} (admin)', () => {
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

  const listar = (query: Record<string, string | number>) =>
    request(t.http).get('/api/v1/users').query(query).set(admin.auth);

  it('FR-025 busca por texto en nombre o email sin distinguir mayúsculas, filtra por rol y estado y pagina', async () => {
    const marca = randomUUID().slice(0, 8);
    await t.sql`update users set name = ${`Rosa ${marca}`} where id = ${(await crearUsuario(t, { rol: 'COMERCIANTE' })).id}`;
    const porEmail = await crearUsuario(t, {
      rol: 'REPARTIDOR',
      email: `${marca}@MERCADO.pe`.toLowerCase(),
    });
    await crearUsuario(t, {
      rol: 'REPARTIDOR',
      estado: 'SUSPENDIDA',
      email: `otro-${marca}@mail.com`,
    });

    const porTexto = await listar({ q: marca.toUpperCase() }).expect(200);
    expect(porTexto.body.total).toBe(3);

    const repartidores = await listar({ q: marca, role: 'REPARTIDOR', status: 'ACTIVA' }).expect(
      200,
    );
    expect(repartidores.body.items.map((u: { id: string }) => u.id)).toEqual([porEmail.id]);

    const pagina1 = await listar({ q: marca, page: 1, pageSize: 2 }).expect(200);
    const pagina2 = await listar({ q: marca, page: 2, pageSize: 2 }).expect(200);
    expect(pagina1.body).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    expect(pagina1.body.items).toHaveLength(2);
    expect(pagina2.body.items).toHaveLength(1);
    const ids = [...pagina1.body.items, ...pagina2.body.items].map((u: { id: string }) => u.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('FR-025 un comodín de SQL en la búsqueda se trata como texto', async () => {
    const respuesta = await listar({ q: '%' }).expect(200);
    expect(respuesta.body.total).toBe(0);
  });

  it('FR-025 nunca devuelve password_hash', async () => {
    const respuesta = await listar({}).expect(200);
    expect(respuesta.body.items.length).toBeGreaterThan(0);
    expect(JSON.stringify(respuesta.body)).not.toMatch(/password|argon2/i);
    expect(Object.keys(respuesta.body.items[0]).sort()).toEqual(
      ['activatedAt', 'createdAt', 'email', 'id', 'name', 'phone', 'role', 'status'].sort(),
    );
  });

  it('FR-005 filtros inválidos responden 400 VALIDACION', async () => {
    const respuesta = await listar({ role: 'ROOT', pageSize: 500 }).expect(400);
    expect(respuesta.body.details.campos.map((c: { campo: string }) => c.campo).sort()).toEqual([
      'pageSize',
      'role',
    ]);
  });

  it('FR-026 el detalle incluye el historial de suspensiones y reactivaciones (vacío si no hay)', async () => {
    const usuario = await crearUsuario(t, { rol: 'COMERCIANTE' });
    const sinHistorial = await request(t.http)
      .get(`/api/v1/users/${usuario.id}`)
      .set(admin.auth)
      .expect(200);
    expect(sinHistorial.body).toMatchObject({ id: usuario.id, historialEstado: [] });

    await t.sql`
      insert into account_status_log (user_id, action, reason, admin_id, created_at) values
        (${usuario.id}, 'SUSPENDER', 'Fraude reportado', ${admin.usuario.id}, now() - interval '1 day'),
        (${usuario.id}, 'REACTIVAR', 'Aclarado con el puesto', ${admin.usuario.id}, now())`;

    const conHistorial = await request(t.http)
      .get(`/api/v1/users/${usuario.id}`)
      .set(admin.auth)
      .expect(200);
    expect(conHistorial.body.historialEstado).toEqual([
      {
        accion: 'SUSPENDER',
        motivo: 'Fraude reportado',
        adminId: admin.usuario.id,
        fecha: expect.any(String),
      },
      {
        accion: 'REACTIVAR',
        motivo: 'Aclarado con el puesto',
        adminId: admin.usuario.id,
        fecha: expect.any(String),
      },
    ]);
    expect(JSON.stringify(conHistorial.body)).not.toMatch(/password|argon2/i);
  });

  it('un id inexistente o mal formado responde 404 NO_ENCONTRADO', async () => {
    for (const id of [randomUUID(), 'no-es-un-uuid']) {
      const respuesta = await request(t.http)
        .get(`/api/v1/users/${id}`)
        .set(admin.auth)
        .expect(404);
      expect(respuesta.body.code).toBe('NO_ENCONTRADO');
    }
  });
});

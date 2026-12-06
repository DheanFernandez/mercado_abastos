import request from 'supertest';
import {
  AUDIT_RECORDER,
  type DatosEntradaAuditoria,
} from '../src/modules/audit/application/audit-recorder.port.js';
import { AuditLogRepository } from '../src/modules/audit/infrastructure/audit-log.repository.js';
import { crearCategoria } from './setup/catalogo.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, auditoriaDe } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Historia 1 (FR-001, FR-002, FR-003, FR-025, FR-026).

describe('categorías (H1)', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  let comerciante: SesionDePrueba;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
    comerciante = await sesionDe(t, 'COMERCIANTE');
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-001 el admin crea una categoría activa, aparece en su lista y queda auditada CATEGORIA_CREADA', async () => {
    const res = await request(t.http)
      .post(`${API}/categories`)
      .set(admin.auth)
      .send({ name: '  Frutas  ' })
      .expect(201);
    // Spec 011: la categoría ahora incluye slug, imagen y orden.
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Frutas',
      isActive: true,
      slug: expect.stringMatching(/^frutas/),
      imageUrl: null,
      order: expect.any(Number),
    });

    const lista = await request(t.http).get(`${API}/categories`).set(admin.auth).expect(200);
    expect(lista.body).toContainEqual(res.body);

    const [registro] = await auditoriaDe(t, 'CATEGORIA_CREADA', res.body.id);
    expect(registro).toMatchObject({
      actor_id: admin.usuario.id,
      entity_type: 'CATEGORIA',
      result: 'OK',
      details: { nombre: 'Frutas' },
    });
  });

  it('FR-001 un nombre repetido sin distinguir mayúsculas ni espacios extremos responde 409 NOMBRE_EN_USO', async () => {
    await crearCategoria(t, admin, 'Verduras');
    const res = await request(t.http)
      .post(`${API}/categories`)
      .set(admin.auth)
      .send({ name: ' verduras ' })
      .expect(409);
    expect(res.body).toMatchObject({ statusCode: 409, code: 'NOMBRE_EN_USO' });
  });

  it('FR-001 un nombre inválido responde 400 VALIDACION con el campo', async () => {
    for (const cuerpo of [
      {},
      { name: 'A' },
      { name: 'x'.repeat(51) },
      { name: 'Frutas', extra: 1 },
    ]) {
      const res = await request(t.http)
        .post(`${API}/categories`)
        .set(admin.auth)
        .send(cuerpo)
        .expect(400);
      expect(res.body.code).toBe('VALIDACION');
    }
  });

  it('FR-001 la lista del admin sale ordenada por nombre sin distinguir mayúsculas e incluye las inactivas', async () => {
    const zeta = await crearCategoria(t, admin, 'Zzz abarrotes');
    const alfa = await crearCategoria(t, admin, 'aaa tubérculos');
    await request(t.http)
      .patch(`${API}/categories/${zeta.id}`)
      .set(admin.auth)
      .send({ isActive: false })
      .expect(200);
    // Spec 011: la lista va por `order` y, a igual `order`, por nombre; se igualan para comprobar el nombre.
    for (const c of [zeta, alfa]) {
      await request(t.http)
        .patch(`${API}/categories/${c.id}`)
        .set(admin.auth)
        .send({ order: 9000 })
        .expect(200);
    }
    const res = await request(t.http).get(`${API}/categories`).set(admin.auth).expect(200);
    const nombres = res.body.map((c: { name: string }) => c.name);
    expect(nombres.indexOf(alfa.name)).toBeLessThan(nombres.indexOf(zeta.name));
    expect(res.body.find((c: { id: string }) => c.id === zeta.id).isActive).toBe(false);
  });

  it('FR-001 renombrar cambia el nombre, audita CATEGORIA_RENOMBRADA y respeta la unicidad', async () => {
    const categoria = await crearCategoria(t, admin, 'Fruta');
    const otra = await crearCategoria(t, admin, 'Legumbres');
    const res = await request(t.http)
      .patch(`${API}/categories/${categoria.id}`)
      .set(admin.auth)
      .send({ name: 'Frutas frescas' })
      .expect(200);
    expect(res.body).toEqual({
      id: categoria.id,
      name: 'Frutas frescas',
      isActive: true,
      slug: expect.any(String),
      imageUrl: null,
      order: expect.any(Number),
    });
    const [registro] = await auditoriaDe(t, 'CATEGORIA_RENOMBRADA', categoria.id);
    expect(registro?.details).toEqual({ antes: 'Fruta', despues: 'Frutas frescas' });

    const choque = await request(t.http)
      .patch(`${API}/categories/${otra.id}`)
      .set(admin.auth)
      .send({ name: 'FRUTAS FRESCAS' })
      .expect(409);
    expect(choque.body.code).toBe('NOMBRE_EN_USO');
    // Renombrarla a su mismo nombre (otras mayúsculas) es válido.
    await request(t.http)
      .patch(`${API}/categories/${otra.id}`)
      .set(admin.auth)
      .send({ name: 'legumbres' })
      .expect(200);
  });

  it('FR-001 desactivar y activar audita CATEGORIA_DESACTIVADA y CATEGORIA_ACTIVADA; repetir el estado no audita', async () => {
    const categoria = await crearCategoria(t, admin);
    const patch = (cuerpo: object) =>
      request(t.http).patch(`${API}/categories/${categoria.id}`).set(admin.auth).send(cuerpo);
    expect((await patch({ isActive: false }).expect(200)).body.isActive).toBe(false);
    await patch({ isActive: false }).expect(200);
    expect((await patch({ isActive: true }).expect(200)).body.isActive).toBe(true);
    await patch({ name: categoria.name }).expect(200);

    expect(await auditoriaDe(t, 'CATEGORIA_DESACTIVADA', categoria.id)).toHaveLength(1);
    expect(await auditoriaDe(t, 'CATEGORIA_ACTIVADA', categoria.id)).toHaveLength(1);
    expect(await auditoriaDe(t, 'CATEGORIA_RENOMBRADA', categoria.id)).toHaveLength(0);
  });

  it('FR-001 PATCH vacío o con campos desconocidos responde 400 y una categoría inexistente 404 NO_ENCONTRADO', async () => {
    const categoria = await crearCategoria(t, admin);
    for (const cuerpo of [{}, { id: categoria.id }, { name: 'Ok nombre', extra: true }]) {
      const res = await request(t.http)
        .patch(`${API}/categories/${categoria.id}`)
        .set(admin.auth)
        .send(cuerpo)
        .expect(400);
      expect(res.body.code).toBe('VALIDACION');
    }
    const ausente = await request(t.http)
      .patch(`${API}/categories/6f1c1e9e-2f7a-4d3b-9c55-0d5b1f3a7e21`)
      .set(admin.auth)
      .send({ isActive: false })
      .expect(404);
    expect(ausente.body.code).toBe('NO_ENCONTRADO');
    const noUuid = await request(t.http)
      .patch(`${API}/categories/no-es-uuid`)
      .set(admin.auth)
      .send({ isActive: false })
      .expect(404);
    expect(noUuid.body.code).toBe('NO_ENCONTRADO');
  });

  it('FR-002 el comerciante lista solo las categorías activas, sin poder ver las inactivas', async () => {
    const activa = await crearCategoria(t, admin);
    const inactiva = await crearCategoria(t, admin);
    await request(t.http)
      .patch(`${API}/categories/${inactiva.id}`)
      .set(admin.auth)
      .send({ isActive: false })
      .expect(200);
    const res = await request(t.http).get(`${API}/categories`).set(comerciante.auth).expect(200);
    const ids = res.body.map((c: { id: string }) => c.id);
    expect(ids).toContain(activa.id);
    expect(ids).not.toContain(inactiva.id);
    expect(res.body.every((c: { isActive: boolean }) => c.isActive)).toBe(true);
  });

  it('FR-025 solo el admin crea y cambia categorías; cliente y repartidor no listan; sin sesión 401', async () => {
    const categoria = await crearCategoria(t, admin);
    const antes = await t.sql`select count(*)::int as n from categories`;
    const cliente = await sesionDe(t, 'CLIENTE');
    const repartidor = await sesionDe(t, 'REPARTIDOR');

    for (const quien of [comerciante, cliente, repartidor]) {
      const peticiones = [
        () => request(t.http).post(`${API}/categories`).set(quien.auth).send({ name: 'Intruso' }),
        () =>
          request(t.http)
            .patch(`${API}/categories/${categoria.id}`)
            .set(quien.auth)
            .send({ name: 'Cambiada' }),
      ];
      for (const peticion of peticiones) {
        const res = await peticion().expect(403);
        expect(res.body).toMatchObject({ statusCode: 403, code: 'ACCESO_DENEGADO' });
      }
    }
    for (const quien of [cliente, repartidor]) {
      await request(t.http).get(`${API}/categories`).set(quien.auth).expect(403);
    }
    await request(t.http).get(`${API}/categories`).expect(401);
    await request(t.http).post(`${API}/categories`).send({ name: 'Sin sesión' }).expect(401);

    const despues = await t.sql`select count(*)::int as n from categories`;
    expect(despues[0]?.n).toBe(antes[0]?.n);
    const [fila] = await t.sql`select name from categories where id = ${categoria.id}`;
    expect(fila?.name).toBe(categoria.name);
  });
});

describe('FR-026 auditoría dentro de la transacción de la categoría', () => {
  it('FR-026 si la auditoría de CATEGORIA_CREADA falla, la categoría no queda creada', async () => {
    const t = await crearAppPrueba({
      ajustar: (builder) =>
        builder.overrideProvider(AUDIT_RECORDER).useFactory({
          inject: [AuditLogRepository],
          factory: (real: AuditLogRepository) => ({
            registrar: (datos: DatosEntradaAuditoria, tx?: never) =>
              datos.accion === 'CATEGORIA_CREADA'
                ? Promise.reject(new Error('fallo simulado de la auditoría'))
                : real.registrar(datos, tx),
          }),
        }),
    });
    try {
      await t.limpiar();
      const admin = await sesionDe(t, 'ADMIN');
      const res = await request(t.http)
        .post(`${API}/categories`)
        .set(admin.auth)
        .send({ name: 'Frutas' })
        .expect(500);
      expect(res.body.code).toBe('ERROR_INTERNO');
      expect(await t.sql`select 1 from categories`).toHaveLength(0);
    } finally {
      await t.cerrar();
    }
  });
});

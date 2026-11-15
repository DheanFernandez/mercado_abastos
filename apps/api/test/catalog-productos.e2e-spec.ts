import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  AUDIT_RECORDER,
  type DatosEntradaAuditoria,
} from '../src/modules/audit/application/audit-recorder.port.js';
import { AuditLogRepository } from '../src/modules/audit/infrastructure/audit-log.repository.js';
import {
  crearCategoria,
  crearProducto,
  cuerpoProducto,
  productoEnBd,
  puestoDe,
  type CategoriaCreada,
} from './setup/catalogo.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, auditoriaDe } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Historia 2 (FR-003 a FR-010, FR-023, FR-026).

describe('productos del puesto (H2)', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  let comerciante: SesionDePrueba;
  let puesto: { id: string; code: string };
  let frutas: CategoriaCreada;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
    comerciante = await sesionDe(t, 'COMERCIANTE');
    puesto = await puestoDe(t, admin, comerciante);
    frutas = await crearCategoria(t, admin, 'Frutas');
  });

  afterAll(async () => {
    await t.cerrar();
  });

  const base = (puestoId = puesto.id) => `${API}/me/stalls/${puestoId}/products`;
  const crear = (cuerpo: Record<string, unknown>, c = comerciante, puestoId = puesto.id) =>
    request(t.http).post(base(puestoId)).set(c.auth).send(cuerpo);
  const patch = (productoId: string, cuerpo: Record<string, unknown>, puestoId = puesto.id) =>
    request(t.http)
      .patch(`${base(puestoId)}/${productoId}`)
      .set(comerciante.auth)
      .send(cuerpo);
  const estado = (productoId: string, status: string, puestoId = puesto.id) =>
    request(t.http)
      .put(`${base(puestoId)}/${productoId}/status`)
      .set(comerciante.auth)
      .send({ status });

  it('FR-004 FR-026 crear un producto válido lo deja ACTIVO con su stock y audita PRODUCTO_CREADO', async () => {
    const res = await crear({
      name: '  Plátano   de seda ',
      description: 'Maduro, de la selva',
      categoryId: frutas.id,
      saleMode: 'POR_KILO',
      presentation: 'kg',
      priceCents: 350,
      stock: '10.000',
    }).expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      stallId: puesto.id,
      name: 'Plátano de seda',
      description: 'Maduro, de la selva',
      categoryId: frutas.id,
      saleMode: 'POR_KILO',
      presentation: 'kg',
      priceCents: 350,
      status: 'ACTIVO',
      stock: '10.000',
      primaryImageUrl: null,
      images: [],
      updatedAt: expect.any(String),
    });

    const [registro] = await auditoriaDe(t, 'PRODUCTO_CREADO', res.body.id);
    expect(registro).toMatchObject({
      actor_id: comerciante.usuario.id,
      entity_type: 'PRODUCTO',
      result: 'OK',
      details: {
        puestoId: puesto.id,
        nombre: 'Plátano de seda',
        categoriaId: frutas.id,
        modoVenta: 'POR_KILO',
        precioCentimos: 350,
        stock: '10.000',
      },
    });
    expect(await productoEnBd(t, res.body.id)).toMatchObject({ stock: '10.000', status: 'ACTIVO' });
  });

  it('FR-005 FR-011 un cuerpo inválido responde 400 VALIDACION indicando el campo y no crea nada', async () => {
    const antes = await t.sql`select count(*)::int as n from products`;
    const casos: [Record<string, unknown>, string][] = [
      [{ priceCents: 3.5 }, 'priceCents'],
      [{ priceCents: 0 }, 'priceCents'],
      [{ priceCents: -10 }, 'priceCents'],
      [{ priceCents: 10_000_000 }, 'priceCents'],
      [{ saleMode: 'POR_CAJA' }, 'saleMode'],
      [{ saleMode: 'POR_UNIDAD', stock: '2.500' }, 'stock'],
      [{ stock: '-1' }, 'stock'],
      [{ stock: '1.2345' }, 'stock'],
      [{ stock: '10000000' }, 'stock'],
      [{ name: 'A' }, 'name'],
      [{ presentation: '' }, 'presentation'],
      [{ categoryId: 'no-es-uuid' }, 'categoryId'],
      [{ status: 'INACTIVO' }, 'status'],
    ];
    for (const [cambio, campo] of casos) {
      const res = await crear(cuerpoProducto(frutas.id, cambio)).expect(400);
      expect(res.body.code).toBe('VALIDACION');
      expect(res.body.details.campos.map((c: { campo: string }) => c.campo)).toContain(campo);
    }
    expect((await t.sql`select count(*)::int as n from products`)[0]?.n).toBe(antes[0]?.n);
  });

  it('FR-011 un producto por unidad con stock entero y uno por kilo con 3 decimales se crean', async () => {
    const palta = await crear(
      cuerpoProducto(frutas.id, {
        name: 'Palta fuerte',
        saleMode: 'POR_UNIDAD',
        presentation: 'unidad',
        stock: '24',
      }),
    ).expect(201);
    expect(palta.body.stock).toBe('24.000');
    const papaya = await crear(
      cuerpoProducto(frutas.id, { name: 'Papaya', stock: '2.350' }),
    ).expect(201);
    expect(papaya.body.stock).toBe('2.350');
  });

  it('FR-007 mismo nombre y presentación se rechaza (sin distinguir mayúsculas); otra presentación u otro puesto sí', async () => {
    await crearProducto(t, comerciante, puesto.id, frutas.id, {
      name: 'Limón sutil',
      presentation: 'bolsa 1 kg',
    });
    const repetido = await crear(
      cuerpoProducto(frutas.id, { name: 'LIMÓN SUTIL'.toLowerCase(), presentation: 'Bolsa 1 kg' }),
    ).expect(409);
    expect(repetido.body.code).toBe('NOMBRE_EN_USO');
    await crear(
      cuerpoProducto(frutas.id, { name: 'Limón sutil', presentation: 'malla 2 kg' }),
    ).expect(201);

    const otroComerciante = await sesionDe(t, 'COMERCIANTE');
    const otroPuesto = await puestoDe(t, admin, otroComerciante);
    await crear(
      cuerpoProducto(frutas.id, { name: 'Limón sutil', presentation: 'bolsa 1 kg' }),
      otroComerciante,
      otroPuesto.id,
    ).expect(201);
  });

  it('FR-003 una categoría inactiva no se asigna a un producto nuevo (409) y una inexistente es un dato inválido (400)', async () => {
    const inactiva = await crearCategoria(t, admin, 'Verduras de hoja');
    await request(t.http)
      .patch(`${API}/categories/${inactiva.id}`)
      .set(admin.auth)
      .send({ isActive: false })
      .expect(200);
    const res = await crear(cuerpoProducto(inactiva.id)).expect(409);
    expect(res.body).toMatchObject({
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'CATEGORIA_INACTIVA' },
    });
    const ausente = await crear(cuerpoProducto(randomUUID())).expect(400);
    expect(ausente.body.details.campos[0]).toMatchObject({ campo: 'categoryId' });
  });

  it('FR-008 FR-026 editar el precio lo guarda y audita el valor anterior y el nuevo; sin cambios no audita', async () => {
    const producto = await crearProducto(t, comerciante, puesto.id, frutas.id, { priceCents: 350 });
    const res = await patch(producto.id, { priceCents: 380 }).expect(200);
    expect(res.body).toMatchObject({ id: producto.id, priceCents: 380 });
    const [registro] = await auditoriaDe(t, 'PRODUCTO_ACTUALIZADO', producto.id);
    expect(registro?.details).toEqual({
      puestoId: puesto.id,
      cambios: { priceCents: { antes: 350, despues: 380 } },
    });

    await patch(producto.id, { priceCents: 380, name: producto.name }).expect(200);
    expect(await auditoriaDe(t, 'PRODUCTO_ACTUALIZADO', producto.id)).toHaveLength(1);
  });

  it('FR-008 se editan nombre, descripción, categoría y presentación; la descripción puede quitarse', async () => {
    const verduras = await crearCategoria(t, admin, 'Verduras');
    const producto = await crearProducto(t, comerciante, puesto.id, frutas.id, {
      description: 'Fresco',
    });
    const res = await patch(producto.id, {
      name: 'Tomate italiano',
      description: null,
      categoryId: verduras.id,
      presentation: 'malla',
    }).expect(200);
    expect(res.body).toMatchObject({
      name: 'Tomate italiano',
      description: null,
      categoryId: verduras.id,
      presentation: 'malla',
    });
    const [registro] = await auditoriaDe(t, 'PRODUCTO_ACTUALIZADO', producto.id);
    expect(Object.keys((registro!.details as { cambios: object }).cambios).sort()).toEqual([
      'categoryId',
      'description',
      'name',
      'presentation',
    ]);
  });

  it('FR-008 el modo de venta, el stock y los campos desconocidos no se editan (400) y el cuerpo vacío tampoco', async () => {
    const producto = await crearProducto(t, comerciante, puesto.id, frutas.id);
    for (const cuerpo of [
      {},
      { saleMode: 'POR_UNIDAD' },
      { stock: '5.000' },
      { status: 'INACTIVO' },
    ]) {
      const res = await patch(producto.id, cuerpo).expect(400);
      expect(res.body.code).toBe('VALIDACION');
    }
    expect(await productoEnBd(t, producto.id)).toMatchObject({
      sale_mode: 'POR_KILO',
      stock: '10.000',
    });
  });

  it('FR-003 FR-007 cambiar a una categoría inactiva se rechaza, conservar la inactiva ya asignada no, y renombrar a un duplicado da 409', async () => {
    const temporal = await crearCategoria(t, admin, 'Temporada');
    const producto = await crearProducto(t, comerciante, puesto.id, temporal.id);
    const otro = await crearProducto(t, comerciante, puesto.id, frutas.id, { name: 'Piña golden' });
    await request(t.http)
      .patch(`${API}/categories/${temporal.id}`)
      .set(admin.auth)
      .send({ isActive: false })
      .expect(200);

    // El producto conserva su categoría inactiva y sigue siendo editable y visible.
    await patch(producto.id, { priceCents: 500 }).expect(200);
    const visto = await request(t.http)
      .get(`${base()}/${producto.id}`)
      .set(comerciante.auth)
      .expect(200);
    expect(visto.body.categoryId).toBe(temporal.id);
    // Cambiar a una categoría inactiva no se permite.
    const res = await patch(otro.id, { categoryId: temporal.id }).expect(409);
    expect(res.body.details.regla).toBe('CATEGORIA_INACTIVA');
    // Conservar la misma categoría inactiva al editar sí.
    await patch(producto.id, { categoryId: temporal.id, priceCents: 520 }).expect(200);

    const duplicado = await patch(otro.id, { name: producto.name, presentation: 'kg' }).expect(409);
    expect(duplicado.body.code).toBe('NOMBRE_EN_USO');
  });

  it('FR-006 FR-026 desactivar y reactivar conserva los datos, audita cada cambio y repetir el estado no audita', async () => {
    const producto = await crearProducto(t, comerciante, puesto.id, frutas.id, { stock: '4.250' });
    expect((await estado(producto.id, 'INACTIVO').expect(200)).body.status).toBe('INACTIVO');
    await estado(producto.id, 'INACTIVO').expect(200);
    expect(await productoEnBd(t, producto.id)).toMatchObject({
      status: 'INACTIVO',
      stock: '4.250',
      price_cents: 350,
    });
    expect((await estado(producto.id, 'ACTIVO').expect(200)).body.status).toBe('ACTIVO');
    expect(await auditoriaDe(t, 'PRODUCTO_DESACTIVADO', producto.id)).toHaveLength(1);
    expect(await auditoriaDe(t, 'PRODUCTO_ACTIVADO', producto.id)).toHaveLength(1);
    const malo = await estado(producto.id, 'BORRADO').expect(400);
    expect(malo.body.code).toBe('VALIDACION');
  });

  it('FR-006 no existe el borrado de productos', async () => {
    const producto = await crearProducto(t, comerciante, puesto.id, frutas.id);
    await request(t.http).delete(`${base()}/${producto.id}`).set(comerciante.auth).expect(404);
    expect(await productoEnBd(t, producto.id)).toBeTruthy();
  });

  it('FR-010 con el puesto INACTIVO o SUSPENDIDO las escrituras responden 409 PUESTO_NO_ACTIVO y las lecturas siguen', async () => {
    for (const estadoPuesto of ['INACTIVO', 'SUSPENDIDO'] as const) {
      const dueno = await sesionDe(t, 'COMERCIANTE');
      const propio = await puestoDe(t, admin, dueno);
      const producto = await crearProducto(t, dueno, propio.id, frutas.id);
      // Pasa de ACTIVO al estado pedido por la API del admin.
      const cuerpo =
        estadoPuesto === 'SUSPENDIDO'
          ? { status: 'SUSPENDIDO', reason: 'Reclamo grave de un cliente' }
          : { status: 'INACTIVO' };
      await request(t.http)
        .put(`${API}/stalls/${propio.id}/status`)
        .set(admin.auth)
        .send(cuerpo)
        .expect(200);

      const regla = { code: 'OPERACION_NO_PERMITIDA', details: { regla: 'PUESTO_NO_ACTIVO' } };
      const lectura = (ruta: string) => request(t.http).get(ruta).set(dueno.auth);
      const escrituras = [
        () => crear(cuerpoProducto(frutas.id), dueno, propio.id),
        () =>
          request(t.http)
            .patch(`${base(propio.id)}/${producto.id}`)
            .set(dueno.auth)
            .send({ priceCents: 400 }),
        () =>
          request(t.http)
            .put(`${base(propio.id)}/${producto.id}/status`)
            .set(dueno.auth)
            .send({ status: 'INACTIVO' }),
      ];
      for (const escribir of escrituras) {
        expect((await escribir().expect(409)).body).toMatchObject(regla);
      }
      expect(await productoEnBd(t, producto.id)).toMatchObject({
        status: 'ACTIVO',
        price_cents: 350,
      });
      expect((await lectura(base(propio.id)).expect(200)).body).toHaveLength(1);
      await lectura(`${base(propio.id)}/${producto.id}`).expect(200);
    }
  });

  it('FR-009 la lista del puesto filtra por estado, categoría y nombre, y sale ordenada por nombre', async () => {
    const dueno = await sesionDe(t, 'COMERCIANTE');
    const propio = await puestoDe(t, admin, dueno);
    const cat1 = await crearCategoria(t, admin, 'Cítricos');
    const cat2 = await crearCategoria(t, admin, 'Raíces');
    const limon = await crearProducto(t, dueno, propio.id, cat1.id, { name: 'Limón sutil' });
    const naranja = await crearProducto(t, dueno, propio.id, cat1.id, { name: 'naranja de jugo' });
    const yuca = await crearProducto(t, dueno, propio.id, cat2.id, { name: 'Yuca blanca' });
    await request(t.http)
      .put(`${base(propio.id)}/${yuca.id}/status`)
      .set(dueno.auth)
      .send({ status: 'INACTIVO' })
      .expect(200);

    const lista = async (query = '') =>
      (
        await request(t.http)
          .get(`${base(propio.id)}${query}`)
          .set(dueno.auth)
          .expect(200)
      ).body.map((p: { id: string }) => p.id);
    expect(await lista()).toEqual([limon.id, naranja.id, yuca.id]);
    expect(await lista('?status=INACTIVO')).toEqual([yuca.id]);
    expect(await lista('?status=ACTIVO')).toEqual([limon.id, naranja.id]);
    expect(await lista(`?categoryId=${cat2.id}`)).toEqual([yuca.id]);
    expect(await lista('?q=LIM')).toEqual([limon.id]);
    expect(await lista('?q=de%20jugo')).toEqual([naranja.id]);
    expect(await lista('?q=100%25')).toEqual([]);
    expect(await lista('?q=%25')).toEqual([]);
    const res = await request(t.http)
      .get(`${base(propio.id)}?status=XX`)
      .set(dueno.auth)
      .expect(400);
    expect(res.body.code).toBe('VALIDACION');
    const [primero] = (await request(t.http).get(base(propio.id)).set(dueno.auth)).body;
    expect(primero).toMatchObject({ id: limon.id, primaryImageUrl: null, stock: '10.000' });
    expect(primero).not.toHaveProperty('images');
  });

  it('FR-023 un producto de otro puesto, o inexistente, bajo un puesto propio responde el mismo 404 NO_ENCONTRADO', async () => {
    const otroComerciante = await sesionDe(t, 'COMERCIANTE');
    const otroPuesto = await puestoDe(t, admin, otroComerciante);
    const ajeno = await crearProducto(t, otroComerciante, otroPuesto.id, frutas.id);
    for (const id of [ajeno.id, randomUUID(), 'no-es-uuid']) {
      for (const res of [
        await request(t.http).get(`${base()}/${id}`).set(comerciante.auth).expect(404),
        await patch(id, { priceCents: 100 }).expect(404),
        await estado(id, 'INACTIVO').expect(404),
      ]) {
        expect(res.body).toMatchObject({ statusCode: 404, code: 'NO_ENCONTRADO' });
      }
    }
    expect(await productoEnBd(t, ajeno.id)).toMatchObject({ price_cents: 350, status: 'ACTIVO' });
  });
});

describe('FR-026 auditoría dentro de la transacción del producto', () => {
  it('FR-026 si la auditoría de PRODUCTO_CREADO falla, el producto no queda creado', async () => {
    const t = await crearAppPrueba({
      ajustar: (builder) =>
        builder.overrideProvider(AUDIT_RECORDER).useFactory({
          inject: [AuditLogRepository],
          factory: (real: AuditLogRepository) => ({
            registrar: (datos: DatosEntradaAuditoria, tx?: never) =>
              datos.accion === 'PRODUCTO_CREADO'
                ? Promise.reject(new Error('fallo simulado de la auditoría'))
                : real.registrar(datos, tx),
          }),
        }),
    });
    try {
      await t.limpiar();
      const admin = await sesionDe(t, 'ADMIN');
      const comerciante = await sesionDe(t, 'COMERCIANTE');
      const puesto = await puestoDe(t, admin, comerciante);
      const categoria = await crearCategoria(t, admin);
      const res = await request(t.http)
        .post(`${API}/me/stalls/${puesto.id}/products`)
        .set(comerciante.auth)
        .send(cuerpoProducto(categoria.id))
        .expect(500);
      expect(res.body.code).toBe('ERROR_INTERNO');
      expect(await t.sql`select 1 from products`).toHaveLength(0);
    } finally {
      await t.cerrar();
    }
  });
});

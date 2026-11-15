import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  crearCategoria,
  crearProducto,
  productoEnBd,
  puestoDe,
  type CategoriaCreada,
} from './setup/catalogo.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, auditoriaDe } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Historia 4 (FR-011 a FR-014, FR-026, SC-010).

describe('ajuste de stock (H4)', () => {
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

  const ajustar = (
    productoId: string,
    cuerpo: Record<string, unknown>,
    quien = comerciante,
    puestoId = puesto.id,
  ) =>
    request(t.http)
      .put(`${API}/me/stalls/${puestoId}/products/${productoId}/stock`)
      .set(quien.auth)
      .send(cuerpo);

  it('FR-012 FR-026 fijar el stock lo cambia y audita STOCK_AJUSTADO con anterior, nuevo y motivo', async () => {
    const producto = await crearProducto(t, comerciante, puesto.id, frutas.id, { stock: '10.000' });
    const res = await ajustar(producto.id, { stock: '8.500', reason: ' merma ' }).expect(200);
    expect(res.body).toMatchObject({ id: producto.id, stock: '8.500' });

    const [registro] = await auditoriaDe(t, 'STOCK_AJUSTADO', producto.id);
    expect(registro).toMatchObject({
      actor_id: comerciante.usuario.id,
      entity_type: 'PRODUCTO',
      result: 'OK',
      details: { puestoId: puesto.id, anterior: '10.000', nuevo: '8.500', motivo: 'merma' },
    });
    expect(await productoEnBd(t, producto.id)).toMatchObject({ stock: '8.500' });
  });

  it('FR-011 un producto por unidad admite un stock entero y uno por kilo hasta 3 decimales; el cero es válido', async () => {
    const palta = await crearProducto(t, comerciante, puesto.id, frutas.id, {
      name: 'Palta fuerte',
      saleMode: 'POR_UNIDAD',
      presentation: 'unidad',
      stock: '24',
    });
    expect(
      (await ajustar(palta.id, { stock: '30', reason: 'llegó mercadería' }).expect(200)).body.stock,
    ).toBe('30.000');
    expect(
      (await ajustar(palta.id, { stock: '0', reason: 'se agotó todo' }).expect(200)).body.stock,
    ).toBe('0.000');
    const papaya = await crearProducto(t, comerciante, puesto.id, frutas.id, { name: 'Papaya' });
    expect(
      (await ajustar(papaya.id, { stock: '2.350', reason: 'recuento a mano' }).expect(200)).body
        .stock,
    ).toBe('2.350');
    expect(
      (await ajustar(papaya.id, { stock: '9999999.999', reason: 'tope del rango' }).expect(200))
        .body.stock,
    ).toBe('9999999.999');
  });

  it('FR-011 FR-012 un valor inválido responde 400 VALIDACION indicando el campo y no cambia nada', async () => {
    const kilo = await crearProducto(t, comerciante, puesto.id, frutas.id, { stock: '5.000' });
    const unidad = await crearProducto(t, comerciante, puesto.id, frutas.id, {
      name: 'Piña golden',
      saleMode: 'POR_UNIDAD',
      presentation: 'unidad',
      stock: '12',
    });
    const casos: [string, Record<string, unknown>, string][] = [
      [kilo.id, { stock: '-1', reason: 'merma de hoy' }, 'stock'],
      [kilo.id, { stock: '1.2345', reason: 'merma de hoy' }, 'stock'],
      [kilo.id, { stock: '10000000', reason: 'merma de hoy' }, 'stock'],
      [kilo.id, { stock: 5, reason: 'merma de hoy' }, 'stock'],
      [kilo.id, { reason: 'merma de hoy' }, 'stock'],
      [kilo.id, { stock: '4.000' }, 'reason'],
      [kilo.id, { stock: '4.000', reason: '' }, 'reason'],
      [kilo.id, { stock: '4.000', reason: 'abc' }, 'reason'],
      [kilo.id, { stock: '4.000', reason: 'x'.repeat(201) }, 'reason'],
      [kilo.id, { stock: '4.000', reason: 'merma de hoy', extra: 1 }, 'extra'],
      [unidad.id, { stock: '2.500', reason: 'media unidad' }, 'stock'],
    ];
    for (const [id, cuerpo, campo] of casos) {
      const res = await ajustar(id, cuerpo).expect(400);
      expect(res.body.code).toBe('VALIDACION');
      expect(res.body.details.campos.map((c: { campo: string }) => c.campo)).toContain(campo);
    }
    expect(await productoEnBd(t, kilo.id)).toMatchObject({ stock: '5.000' });
    expect(await productoEnBd(t, unidad.id)).toMatchObject({ stock: '12.000' });
    expect(await auditoriaDe(t, 'STOCK_AJUSTADO', kilo.id)).toHaveLength(0);
    expect(await auditoriaDe(t, 'STOCK_AJUSTADO', unidad.id)).toHaveLength(0);
  });

  it('FR-012 ajustar al valor que ya tiene responde 200 sin cambios ni auditoría', async () => {
    const producto = await crearProducto(t, comerciante, puesto.id, frutas.id, { stock: '7.250' });
    const marca = () =>
      t.sql<{ updated_at: Date; updated_by: string | null }[]>`
        select updated_at, updated_by from products where id = ${producto.id}`;
    const [antes] = await marca();
    const res = await ajustar(producto.id, { stock: '7.25', reason: 'sin novedades' }).expect(200);
    expect(res.body.stock).toBe('7.250');
    expect(await auditoriaDe(t, 'STOCK_AJUSTADO', producto.id)).toHaveLength(0);
    // La fila no se tocó: ni la fecha de cambio ni el usuario que cambió.
    expect((await marca())[0]).toEqual(antes);
  });

  it('FR-010 con el puesto no ACTIVO el ajuste responde 409 PUESTO_NO_ACTIVO y no cambia el stock', async () => {
    const dueno = await sesionDe(t, 'COMERCIANTE');
    const propio = await puestoDe(t, admin, dueno);
    const producto = await crearProducto(t, dueno, propio.id, frutas.id, { stock: '3.000' });
    await request(t.http)
      .put(`${API}/stalls/${propio.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDIDO', reason: 'Reclamo grave de un cliente' })
      .expect(200);
    const res = await ajustar(
      producto.id,
      { stock: '9.000', reason: 'llegó mercadería' },
      dueno,
      propio.id,
    ).expect(409);
    expect(res.body).toMatchObject({
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'PUESTO_NO_ACTIVO' },
    });
    expect(await productoEnBd(t, producto.id)).toMatchObject({ stock: '3.000' });
  });

  it('FR-023 un producto de otro puesto o inexistente responde 404 NO_ENCONTRADO y no cambia nada', async () => {
    const otro = await sesionDe(t, 'COMERCIANTE');
    const otroPuesto = await puestoDe(t, admin, otro);
    const ajeno = await crearProducto(t, otro, otroPuesto.id, frutas.id, { stock: '3.000' });
    for (const id of [ajeno.id, randomUUID(), 'no-es-uuid']) {
      const res = await ajustar(id, { stock: '9.000', reason: 'intento ajeno' }).expect(404);
      expect(res.body.code).toBe('NO_ENCONTRADO');
    }
    expect(await productoEnBd(t, ajeno.id)).toMatchObject({ stock: '3.000' });
  });

  it('SC-010 FR-013 dos ajustes simultáneos dejan dos registros encadenados anterior→nuevo y el stock del último', async () => {
    for (let i = 0; i < 12; i++) {
      const producto = await crearProducto(t, comerciante, puesto.id, frutas.id, {
        name: `Plátano de seda ${i}`,
        stock: '10.000',
      });
      const [a, b] = await Promise.all([
        ajustar(producto.id, { stock: '8.000', reason: 'merma de la mañana' }),
        ajustar(producto.id, { stock: '6.500', reason: 'venta en el puesto' }),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);

      const registros = await auditoriaDe(t, 'STOCK_AJUSTADO', producto.id);
      expect(registros).toHaveLength(2);
      const [primero, segundo] = registros.map(
        (r) => r.details as { anterior: string; nuevo: string },
      );
      expect(primero!.anterior).toBe('10.000');
      expect(segundo!.anterior).toBe(primero!.nuevo);
      expect(['8.000', '6.500']).toContain(primero!.nuevo);
      expect((await productoEnBd(t, producto.id))?.stock).toBe(segundo!.nuevo);
    }
  });

  it('FR-014 ninguna operación de esta spec descuenta el stock: crear, editar y cambiar de estado lo dejan igual', async () => {
    const producto = await crearProducto(t, comerciante, puesto.id, frutas.id, { stock: '4.321' });
    await request(t.http)
      .patch(`${API}/me/stalls/${puesto.id}/products/${producto.id}`)
      .set(comerciante.auth)
      .send({ priceCents: 999 })
      .expect(200);
    await request(t.http)
      .put(`${API}/me/stalls/${puesto.id}/products/${producto.id}/status`)
      .set(comerciante.auth)
      .send({ status: 'INACTIVO' })
      .expect(200);
    expect(await productoEnBd(t, producto.id)).toMatchObject({ stock: '4.321' });
  });
});

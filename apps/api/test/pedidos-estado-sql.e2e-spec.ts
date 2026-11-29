import { randomUUID } from 'node:crypto';
import type { AccionAuditoria } from '@mercado/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { validarDetalles } from '../src/modules/audit/domain/detalles-por-accion.js';
import {
  cambiarEstadoSql,
  conectar,
  crearPedidoSql,
  esError,
  insertarCategoria,
  insertarProducto,
  insertarPuesto,
  insertarUsuario,
  stockDe,
  subpedidosDe,
  type ErrorFuncion,
  type ResultadoEstado,
  type ResultadoPedido,
} from './setup/pedidos-sql.js';

// cambiar_estado_subpedido llamada directamente con SQL (specs 005+006, research R4).

const sql = conectar();

function ok<T extends ResultadoPedido | ResultadoEstado>(r: T | ErrorFuncion): T {
  if (esError(r))
    throw new Error(`Se esperaba éxito y llegó ${r.codigo}: ${JSON.stringify(r.detalle)}`);
  return r;
}
function fallo(r: ResultadoEstado | ErrorFuncion): ErrorFuncion {
  if (!esError(r)) throw new Error(`Se esperaba un error y llegó ${r.estado}`);
  return r;
}

/** Pedido de 2 puestos: plátano (A, por kilo) y palta (B, por unidad). */
async function pedidoDeDos() {
  const categoria = await insertarCategoria(sql);
  const cliente = await insertarUsuario(sql, 'CLIENTE');
  const puestoA = await insertarPuesto(sql);
  const puestoB = await insertarPuesto(sql);
  const platano = await insertarProducto(sql, puestoA.id, categoria, {
    name: 'Plátano de seda',
    stock: '10.000',
  });
  const palta = await insertarProducto(sql, puestoB.id, categoria, {
    name: 'Palta fuerte',
    sale_mode: 'POR_UNIDAD',
    presentation: 'unidad',
    price_cents: 200,
    stock: '12',
  });
  const { order_id } = ok(
    await crearPedidoSql(sql, cliente, [
      { product_id: platano, quantity: '2.5' },
      { product_id: palta, quantity: '4' },
    ]),
  );
  const subs = await subpedidosDe(sql, order_id);
  const subDe = (puestoId: string) => subs.find((s) => s.stall_id === puestoId)!.id;
  return {
    cliente,
    puestoA,
    puestoB,
    platano,
    palta,
    pedido: order_id,
    subA: subDe(puestoA.id),
    subB: subDe(puestoB.id),
  };
}

describe('cambiar_estado_subpedido (SQL)', () => {
  beforeEach(async () => {
    await sql.unsafe(
      'truncate order_items, sub_orders, orders, stock_movements, product_images, products, categories, stores, stalls, sectors, users cascade',
    );
  });
  afterAll(async () => {
    await sql.end();
  });

  it('FR-016 el comerciante acepta, marca listo y entrega en orden', async () => {
    const e = await pedidoDeDos();
    const m = e.puestoA.comercianteId;
    expect(ok(await cambiarEstadoSql(sql, e.subA, m, 'COMERCIANTE', 'ACEPTAR')).estado).toBe(
      'ACEPTADO',
    );
    expect(ok(await cambiarEstadoSql(sql, e.subA, m, 'COMERCIANTE', 'MARCAR_LISTO')).estado).toBe(
      'LISTO',
    );
    const r = ok(await cambiarEstadoSql(sql, e.subA, m, 'COMERCIANTE', 'ENTREGAR'));
    expect(r).toMatchObject({ estado: 'ENTREGADO', subpedido_id: e.subA, pedido_id: e.pedido });
    // Sin devolver stock en el avance normal.
    expect(await stockDe(sql, e.platano)).toBe('7.500');
    const acciones = await sql<{ action: string }[]>`
      select action from audit_log where entity_id = ${e.subA} order by id`;
    expect(acciones.map((a) => a.action)).toEqual([
      'SUBPEDIDO_ACEPTADO',
      'SUBPEDIDO_LISTO',
      'SUBPEDIDO_ENTREGADO',
    ]);
  });

  it('FR-017 RB-03 rechazar con motivo devuelve el stock, registra el movimiento y audita', async () => {
    const e = await pedidoDeDos();
    const r = ok(
      await cambiarEstadoSql(
        sql,
        e.subA,
        e.puestoA.comercianteId,
        'COMERCIANTE',
        'RECHAZAR',
        '  Sin producto fresco  ',
      ),
    );
    expect(r.estado).toBe('RECHAZADO');
    expect(await stockDe(sql, e.platano)).toBe('10.000');
    expect(await stockDe(sql, e.palta)).toBe('8.000'); // el otro subpedido no se toca
    const [sub] = await sql`select status, reason from sub_orders where id = ${e.subA}`;
    expect(sub).toMatchObject({ status: 'RECHAZADO', reason: 'Sin producto fresco' });
    const [mov] = await sql`select type, quantity, stock_before, stock_after, reason, sub_order_id
      from stock_movements where type = 'DEVOLUCION'`;
    expect(mov).toMatchObject({
      type: 'DEVOLUCION',
      quantity: '2.500',
      stock_before: '7.500',
      stock_after: '10.000',
      reason: 'Rechazado: Sin producto fresco',
      sub_order_id: e.subA,
    });
    const filas = await sql<{ action: string; details: Record<string, unknown> }[]>`
      select action, details from audit_log
      where action in ('SUBPEDIDO_RECHAZADO', 'STOCK_DEVUELTO') and details ->> 'pedidoId' = ${e.pedido}`;
    expect(filas.map((f) => f.action).sort()).toEqual(['STOCK_DEVUELTO', 'SUBPEDIDO_RECHAZADO']);
    expect(filas.find((f) => f.action === 'STOCK_DEVUELTO')!.details.causa).toBe('RECHAZADO');
    for (const f of filas)
      expect(() => validarDetalles(f.action as AccionAuditoria, f.details)).not.toThrow();
  });

  it('FR-017 el cliente cancela un subpedido PENDIENTE: stock devuelto y PEDIDO_CANCELADO', async () => {
    const e = await pedidoDeDos();
    const r = ok(
      await cambiarEstadoSql(sql, e.subB, e.cliente, 'CLIENTE', 'CANCELAR', null, e.pedido),
    );
    expect(r.estado).toBe('CANCELADO');
    expect(await stockDe(sql, e.palta)).toBe('12.000');
    const [mov] = await sql`select reason from stock_movements where type = 'DEVOLUCION'`;
    expect(mov!.reason).toBe('Cancelación del cliente');
    const [a] = await sql<{ details: Record<string, unknown> }[]>`
      select details from audit_log where action = 'PEDIDO_CANCELADO' and entity_id = ${e.subB}`;
    expect(a!.details).toEqual({
      pedidoId: e.pedido,
      puestoId: e.puestoB.id,
      pedidoCancelado: false,
    });
    // Al cancelar también el otro, el pedido queda cancelado por completo.
    ok(await cambiarEstadoSql(sql, e.subA, e.cliente, 'CLIENTE', 'CANCELAR'));
    const [b] = await sql<{ details: Record<string, unknown> }[]>`
      select details from audit_log where action = 'PEDIDO_CANCELADO' and entity_id = ${e.subA}`;
    expect(b!.details.pedidoCancelado).toBe(true);
  });

  it('FR-019 repetir una acción da TRANSICION_INVALIDA y no devuelve el stock dos veces', async () => {
    const e = await pedidoDeDos();
    const m = e.puestoA.comercianteId;
    ok(await cambiarEstadoSql(sql, e.subA, m, 'COMERCIANTE', 'RECHAZAR', 'Producto en mal estado'));
    const r = fallo(
      await cambiarEstadoSql(sql, e.subA, m, 'COMERCIANTE', 'RECHAZAR', 'Producto en mal estado'),
    );
    expect(r).toEqual({
      codigo: 'TRANSICION_INVALIDA',
      detalle: { estadoActual: 'RECHAZADO', accion: 'RECHAZAR' },
    });
    expect(await stockDe(sql, e.platano)).toBe('10.000');
    const [{ n }] = await sql<
      { n: string }[]
    >`select count(*) as n from stock_movements where type = 'DEVOLUCION'`;
    expect(Number(n)).toBe(1);
  });

  it('FR-016 transiciones fuera de la máquina → TRANSICION_INVALIDA (cancelar un ACEPTADO, entregar un PENDIENTE)', async () => {
    const e = await pedidoDeDos();
    const m = e.puestoA.comercianteId;
    expect(fallo(await cambiarEstadoSql(sql, e.subA, m, 'COMERCIANTE', 'ENTREGAR')).codigo).toBe(
      'TRANSICION_INVALIDA',
    );
    // Spec 008: PENDIENTE → LISTO directo ya es válido (ACEPTADO es opcional); se prueba en pagos-funciones-sql.
    ok(await cambiarEstadoSql(sql, e.subA, m, 'COMERCIANTE', 'ACEPTAR'));
    expect(
      fallo(await cambiarEstadoSql(sql, e.subA, e.cliente, 'CLIENTE', 'CANCELAR')).codigo,
    ).toBe('TRANSICION_INVALIDA');
    // Spec 008: desde ACEPTADO el comerciante sí puede rechazar (y el stock vuelve); un RECHAZADO es final.
    ok(await cambiarEstadoSql(sql, e.subA, m, 'COMERCIANTE', 'RECHAZAR', 'Ya no tengo'));
    expect(
      fallo(await cambiarEstadoSql(sql, e.subA, m, 'COMERCIANTE', 'RECHAZAR', 'Ya no tengo'))
        .codigo,
    ).toBe('TRANSICION_INVALIDA');
    expect(await stockDe(sql, e.platano)).toBe('10.000');
  });

  it('RB-01 un subpedido de otro puesto, de otro cliente o inexistente → NO_ENCONTRADO', async () => {
    const e = await pedidoDeDos();
    const otroCliente = await insertarUsuario(sql, 'CLIENTE');
    const otroComerciante = await insertarUsuario(sql, 'COMERCIANTE');
    const casos: [string, string, 'CLIENTE' | 'COMERCIANTE' | 'ADMIN', string][] = [
      [e.subA, e.puestoB.comercianteId, 'COMERCIANTE', 'ACEPTAR'], // comerciante B opera subpedido de A
      [e.subA, otroComerciante, 'COMERCIANTE', 'ACEPTAR'],
      [e.subA, otroCliente, 'CLIENTE', 'CANCELAR'],
      [randomUUID(), e.puestoA.comercianteId, 'COMERCIANTE', 'ACEPTAR'],
      [e.subA, await insertarUsuario(sql, 'ADMIN'), 'ADMIN', 'ACEPTAR'],
    ];
    for (const [sub, actor, rol, accion] of casos) {
      const r = fallo(
        await cambiarEstadoSql(
          sql,
          sub,
          actor,
          rol,
          accion,
          accion === 'RECHAZAR' ? 'motivo largo' : null,
        ),
      );
      expect(r.codigo).toBe('NO_ENCONTRADO');
    }
    // Un pedido distinto del real tampoco coincide.
    expect(
      fallo(
        await cambiarEstadoSql(sql, e.subA, e.cliente, 'CLIENTE', 'CANCELAR', null, randomUUID()),
      ).codigo,
    ).toBe('NO_ENCONTRADO');
    const [sub] = await sql`select status from sub_orders where id = ${e.subA}`;
    expect(sub!.status).toBe('PENDIENTE');
    expect(await stockDe(sql, e.platano)).toBe('7.500');
  });

  it('FR-016 RECHAZAR sin motivo o con motivo corto → VALIDACION y no cambia nada', async () => {
    const e = await pedidoDeDos();
    for (const motivo of [null, '', '   ', 'no']) {
      const r = fallo(
        await cambiarEstadoSql(
          sql,
          e.subA,
          e.puestoA.comercianteId,
          'COMERCIANTE',
          'RECHAZAR',
          motivo,
        ),
      );
      expect(r.codigo).toBe('VALIDACION');
      expect(r.detalle.campos).toEqual([expect.objectContaining({ campo: 'reason' })]);
    }
    const [sub] = await sql`select status from sub_orders where id = ${e.subA}`;
    expect(sub!.status).toBe('PENDIENTE');
    expect(await stockDe(sql, e.platano)).toBe('7.500');
  });
});

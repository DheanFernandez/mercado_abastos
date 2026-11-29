import { randomUUID } from 'node:crypto';
import { ACCIONES_AUDITORIA } from '@mercado/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  conectar,
  crearPedidoSql,
  esError,
  insertarCategoria,
  insertarProducto,
  insertarPuesto,
  insertarUsuario,
} from './setup/pedidos-sql.js';

// Spec 008, T020: esquema de las tablas y columnas de pago, sus restricciones y la ampliación del CHECK de auditoría.

const sql = conectar();

beforeEach(async () => {
  await sql.unsafe(
    'truncate refunds, payments, webhook_events, order_items, sub_orders, orders, stock_movements, product_images, products, categories, stores, stalls, sectors, users cascade',
  );
});
afterAll(async () => {
  await sql.end();
});

async function pedidoBase() {
  const categoria = await insertarCategoria(sql);
  const cliente = await insertarUsuario(sql, 'CLIENTE');
  const puesto = await insertarPuesto(sql);
  const producto = await insertarProducto(sql, puesto.id, categoria, { stock: '10.000' });
  const r = await crearPedidoSql(sql, cliente, [{ product_id: producto, quantity: '1' }]);
  if (esError(r)) throw new Error(r.codigo);
  const [sub] = await sql<
    { id: string }[]
  >`select id from sub_orders where order_id = ${r.order_id}`;
  return { pedido: r.order_id, sub: sub!.id };
}

describe('esquema de pago (spec 008)', () => {
  it('FR-005 el CHECK de payment_status admite los 7 estados y rechaza otro', async () => {
    const e = await pedidoBase();
    for (const estado of [
      'PENDIENTE_PAGO',
      'PAGADO',
      'RECHAZADO_PAGO',
      'EXPIRADO',
      'REEMBOLSADO_PARCIAL',
      'REEMBOLSADO',
    ]) {
      await sql`update orders set payment_status = ${estado}, payment_expires_at = now() where id = ${e.pedido}`;
    }
    await expect(
      sql`update orders set payment_status = 'OTRO', payment_expires_at = now() where id = ${e.pedido}`,
    ).rejects.toThrow('orders_payment_status_valido');
  });

  it('FR-001 un pedido con pago exige hora límite y el envío no puede ser negativo', async () => {
    const e = await pedidoBase();
    await expect(
      sql`update orders set payment_status = 'PENDIENTE_PAGO' where id = ${e.pedido}`,
    ).rejects.toThrow('orders_expiracion_coherente');
    await expect(sql`update orders set shipping_cents = -1 where id = ${e.pedido}`).rejects.toThrow(
      'orders_shipping_no_negativo',
    );
  });

  it('FR-004 la liquidación es subtotal − comisión (columna generada) y la comisión se acota', async () => {
    const e = await pedidoBase();
    const [fila] = await sql<{ subtotal: string; comision: string; liquidacion: string }[]>`
      select subtotal_cents::text as subtotal, commission_cents::text as comision, settlement_cents::text as liquidacion
      from sub_orders where id = ${e.sub}`;
    expect(fila).toEqual({ subtotal: '350', comision: '0', liquidacion: '350' });
    await sql`update sub_orders set commission_cents = 35, commission_pct = 10 where id = ${e.sub}`;
    const [x] = await sql<
      { l: string }[]
    >`select settlement_cents::text as l from sub_orders where id = ${e.sub}`;
    expect(x!.l).toBe('315');
    await expect(
      sql`update sub_orders set commission_cents = 351 where id = ${e.sub}`,
    ).rejects.toThrow('sub_orders_commission_valida');
    await expect(
      sql`update sub_orders set commission_pct = 101 where id = ${e.sub}`,
    ).rejects.toThrow('sub_orders_commission_pct_valido');
  });

  it('FR-016 CANCELADO puede llevar motivo; RECHAZADO lo exige; el resto no lo admite', async () => {
    const e = await pedidoBase();
    await expect(
      sql`update sub_orders set status = 'RECHAZADO' where id = ${e.sub}`,
    ).rejects.toThrow('sub_orders_reason_por_estado');
    await expect(
      sql`update sub_orders set reason = 'suelto, sin estado' where id = ${e.sub}`,
    ).rejects.toThrow('sub_orders_reason_por_estado');
    await sql`update sub_orders set status = 'CANCELADO', reason = 'Pago no realizado' where id = ${e.sub}`;
  });

  it('FR-008 mp_payment_id y request_id son únicos; un solo pago APLICADO por pedido', async () => {
    const e = await pedidoBase();
    await sql`insert into payments (order_id, mp_payment_id, status, amount_cents, currency, outcome)
              values (${e.pedido}, '1001', 'approved', 350, 'PEN', 'APLICADO')`;
    await expect(
      sql`insert into payments (order_id, mp_payment_id, status, amount_cents, currency, outcome)
          values (${e.pedido}, '1001', 'approved', 350, 'PEN', 'REGISTRADO')`,
    ).rejects.toThrow('payments_mp_payment_uidx');
    await expect(
      sql`insert into payments (order_id, mp_payment_id, status, amount_cents, currency, outcome)
          values (${e.pedido}, '1002', 'approved', 350, 'PEN', 'APLICADO')`,
    ).rejects.toThrow('payments_un_aplicado_uidx');
    await expect(
      sql`insert into payments (order_id, mp_payment_id, status, amount_cents, currency, outcome)
          values (${e.pedido}, '1003', 'raro', 350, 'PEN', 'REGISTRADO')`,
    ).rejects.toThrow('payments_status_valido');
    await sql`insert into webhook_events (request_id, topic) values ('req-1', 'payment')`;
    await expect(
      sql`insert into webhook_events (request_id, topic) values ('req-1', 'payment')`,
    ).rejects.toThrow('webhook_events_request_uidx');
  });

  it('FR-015 un reembolso por subpedido, uno de envío y uno total por pedido; COMPLETADO exige su id', async () => {
    const e = await pedidoBase();
    const [pago] = await sql<{ id: string }[]>`
      insert into payments (order_id, mp_payment_id, status, amount_cents, currency, outcome)
      values (${e.pedido}, '2001', 'approved', 350, 'PEN', 'APLICADO') returning id`;
    const insertar = (tipo: string, sub: string | null, monto = 100) =>
      sql`insert into refunds (order_id, sub_order_id, payment_id, type, amount_cents)
          values (${e.pedido}, ${sub}, ${pago!.id}, ${tipo}, ${monto})`;
    await insertar('SUBPEDIDO', e.sub);
    await expect(insertar('SUBPEDIDO', e.sub)).rejects.toThrow('refunds_subpedido_uidx');
    await insertar('ENVIO', null);
    await expect(insertar('ENVIO', null)).rejects.toThrow('refunds_envio_uidx');
    await insertar('TOTAL', null);
    await expect(insertar('TOTAL', null)).rejects.toThrow('refunds_total_uidx');
    await insertar('DUPLICADO', null);
    await insertar('DUPLICADO', null);
    await expect(insertar('SUBPEDIDO', null)).rejects.toThrow('refunds_subpedido_coherente');
    await expect(insertar('ENVIO', null, 0)).rejects.toThrow('refunds_amount_positivo');
    await expect(
      sql`update refunds set status = 'COMPLETADO' where order_id = ${e.pedido} and type = 'ENVIO'`,
    ).rejects.toThrow('refunds_completado_con_id');
  });

  it('Principio III las tablas nuevas tienen RLS activado y ninguna política', async () => {
    const filas = await sql<{ relrowsecurity: boolean }[]>`
      select relrowsecurity from pg_class where relname in ('payments', 'refunds', 'webhook_events') and relkind = 'r'`;
    expect(filas).toHaveLength(3);
    expect(filas.every((f) => f.relrowsecurity)).toBe(true);
    expect(
      await sql`select 1 from pg_policies where tablename in ('payments', 'refunds', 'webhook_events')`,
    ).toHaveLength(0);
  });

  it('FR-021 el CHECK de auditoría admite las 70 acciones, incluidas las 14 de pago, y rechaza otra', async () => {
    expect(ACCIONES_AUDITORIA).toHaveLength(70);
    const [{ def }] = await sql<{ def: string }[]>`
      select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'audit_log_action_valida'`.then(
      (f) => f as { def: string }[],
    );
    expect(def.match(/'[A-Z_]+'::text/g)).toHaveLength(70);
    for (const accion of ['PAGO_APROBADO', 'REEMBOLSO_FALLIDO', 'WEBHOOK_FIRMA_INVALIDA']) {
      await sql`insert into audit_log (action, entity_type, entity_id, result, details)
                values (${accion}, 'PEDIDO', ${randomUUID()}, 'OK', '{}')`;
    }
    await expect(
      sql`insert into audit_log (action, entity_type, entity_id, result, details)
          values ('PAGO_INVENTADO', 'PEDIDO', 'x', 'OK', '{}')`,
    ).rejects.toThrow('audit_log_action_valida');
  });

  it('FR-001 los pedidos creados sin pago quedan NO_APLICA, sin envío y sin hora límite', async () => {
    const e = await pedidoBase();
    const [o] = await sql<{ s: string; e: string; x: string | null }[]>`
      select payment_status as s, shipping_cents::text as e, payment_expires_at::text as x from orders where id = ${e.pedido}`;
    expect(o).toEqual({ s: 'NO_APLICA', e: '0', x: null });
  });
});

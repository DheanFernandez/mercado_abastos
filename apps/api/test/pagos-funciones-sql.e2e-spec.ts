import { randomUUID } from 'node:crypto';
import {
  ESTADOS_PAGO,
  type AccionAuditoria,
  type EstadoPago,
  type EstadoPagoProveedor,
} from '@mercado/shared';
import { decidirPago } from '../src/modules/payments/domain/estado-pago.js';
import { afterAll, describe, expect, it } from 'vitest';
import { validarDetalles } from '../src/modules/audit/domain/detalles-por-accion.js';
import {
  cambiarEstadoSql,
  capturar,
  conectar,
  esError,
  insertarCategoria,
  insertarProducto,
  insertarPuesto,
  insertarUsuario,
  stockDe,
  subpedidosDe,
  type ErrorFuncion,
} from './setup/pedidos-sql.js';

// Funciones SQL de pago llamadas directamente (spec 008, research R3 y R5): crear_pedido v2, preparar_pago,
// registrar_pago (matriz de decisión), expiración, cancelación y reembolsos.

const sql = conectar();
afterAll(async () => {
  await sql.end();
});

type Json = Record<string, unknown>;
const ok = <T>(r: T | ErrorFuncion): T => {
  if (esError(r))
    throw new Error(`Se esperaba éxito y llegó ${r.codigo}: ${JSON.stringify(r.detalle)}`);
  return r;
};
const fallo = (r: unknown): ErrorFuncion => {
  if (!esError(r)) throw new Error(`Se esperaba un error y llegó ${JSON.stringify(r)}`);
  return r;
};

async function llamar<T = Json>(consulta: Promise<{ r: T }[]>): Promise<T | ErrorFuncion> {
  return capturar(async () => (await consulta)[0]!.r);
}

interface Escenario {
  cliente: string;
  otro: string;
  admin: string;
  comercianteA: string;
  comercianteB: string;
  platano: string;
  palta: string;
  pedido: string;
  subA: string;
  subB: string;
  total: number;
}

/** Pedido de 2 puestos con pago: plátano 1 kg (350 = A) y 2 paltas (400 = B) + envío 500 = 1250. */
async function crearConPago(
  opciones: { comision?: number; envio?: number; minutos?: number } = {},
): Promise<Escenario> {
  const categoria = await insertarCategoria(sql);
  const cliente = await insertarUsuario(sql, 'CLIENTE');
  const otro = await insertarUsuario(sql, 'CLIENTE');
  const admin = await insertarUsuario(sql, 'ADMIN');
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
  const items = [
    { product_id: platano, quantity: '1.000' },
    { product_id: palta, quantity: '2' },
  ];
  const { order_id } = ok(
    await llamar<{ order_id: string; reutilizado: boolean }>(sql`
      select crear_pedido(${cliente}::uuid, ${randomUUID()}::uuid, ${sql.json(items)}::jsonb, '{}'::jsonb,
                          ${opciones.envio ?? 500}::bigint, ${opciones.minutos ?? 30}::int,
                          ${opciones.comision ?? 0}::numeric, true) as r`),
  );
  const subs = await subpedidosDe(sql, order_id);
  const [o] = await sql<
    { total: string }[]
  >`select total_cents::text as total from orders where id = ${order_id}`;
  return {
    cliente,
    otro,
    admin,
    comercianteA: puestoA.comercianteId,
    comercianteB: puestoB.comercianteId,
    platano,
    palta,
    pedido: order_id,
    subA: subs.find((s) => s.stall_id === puestoA.id)!.id,
    subB: subs.find((s) => s.stall_id === puestoB.id)!.id,
    total: Number(o!.total),
  };
}

const estadoPago = async (pedido: string) =>
  (await sql<{ s: string }[]>`select payment_status as s from orders where id = ${pedido}`)[0]!.s;

interface RespuestaPago {
  resultado: string;
  estado_pago: string | null;
  cambio: boolean;
  reembolso_id?: string;
}

function registrarPago(
  e: Pick<Escenario, 'pedido' | 'total'>,
  p: { id: string; status?: string; monto?: number; moneda?: string; aprobadoEn?: string | null },
) {
  return llamar<RespuestaPago>(sql`
    select registrar_pago(${e.pedido}::uuid, ${p.id}, ${p.status ?? 'approved'}, 'accredited',
                          ${p.monto ?? e.total}::bigint, ${p.moneda ?? 'PEN'},
                          ${p.aprobadoEn === undefined ? new Date().toISOString() : p.aprobadoEn}::timestamptz,
                          '{}'::jsonb) as r`);
}

const idPago = () => String(Math.floor(Math.random() * 1e12));

async function vencer(pedido: string, minutos = 5) {
  await sql`update orders set payment_expires_at = now() - make_interval(mins => ${minutos}) where id = ${pedido}`;
}

describe('crear_pedido v2 (FR-001, FR-002, FR-004)', () => {
  it('FR-001 FR-002 con pago: PENDIENTE_PAGO, envío fijo, total = Σ + envío y hora límite', async () => {
    const e = await crearConPago();
    expect(e.total).toBe(350 + 400 + 500);
    const [o] = await sql<{ s: string; envio: string; dentro: boolean }[]>`
      select payment_status as s, shipping_cents::text as envio,
             payment_expires_at between now() + interval '29 minutes' and now() + interval '31 minutes' as dentro
        from orders where id = ${e.pedido}`;
    expect(o).toEqual({ s: 'PENDIENTE_PAGO', envio: '500', dentro: true });
  });

  it('FR-004 la comisión es una copia fija por subpedido y la liquidación = subtotal − comisión', async () => {
    const e = await crearConPago({ comision: 10 });
    const filas = await sql<
      { subtotal: string; comision: string; liquidacion: string; pct: string }[]
    >`
      select subtotal_cents::text as subtotal, commission_cents::text as comision,
             settlement_cents::text as liquidacion, commission_pct::text as pct
        from sub_orders where order_id = ${e.pedido} order by subtotal_cents`;
    expect(filas).toEqual([
      { subtotal: '350', comision: '35', liquidacion: '315', pct: '10.00' },
      { subtotal: '400', comision: '40', liquidacion: '360', pct: '10.00' },
    ]);
  });

  it('FR-019 sin pago el pedido nace NO_APLICA y sin envío, como en la 005', async () => {
    const categoria = await insertarCategoria(sql);
    const cliente = await insertarUsuario(sql, 'CLIENTE');
    const puesto = await insertarPuesto(sql);
    const producto = await insertarProducto(sql, puesto.id, categoria);
    const { order_id } = ok(
      await llamar<{ order_id: string }>(sql`
        select crear_pedido(${cliente}::uuid, ${randomUUID()}::uuid,
                            ${sql.json([{ product_id: producto, quantity: '1.000' }])}::jsonb) as r`),
    );
    const [o] = await sql<{ s: string; envio: string; total: string; x: string | null }[]>`
      select payment_status as s, shipping_cents::text as envio, total_cents::text as total,
             payment_expires_at::text as x from orders where id = ${order_id}`;
    expect(o).toEqual({ s: 'NO_APLICA', envio: '0', total: '350', x: null });
  });

  it('SC-004 crear un pedido libera antes el stock retenido por pedidos vencidos (respaldo sin pg_cron)', async () => {
    const abandonado = await crearConPago();
    await vencer(abandonado.pedido);
    expect(await stockDe(sql, abandonado.platano)).toBe('9.000');
    // Otro comprador entra a comprar con pago: el barrido del propio crear_pedido devuelve el stock.
    const otro = await insertarUsuario(sql, 'CLIENTE');
    ok(
      await llamar(sql`
        select crear_pedido(${otro}::uuid, ${randomUUID()}::uuid,
                            ${sql.json([{ product_id: abandonado.palta, quantity: '1' }])}::jsonb, '{}'::jsonb,
                            500::bigint, 30::int, 0::numeric, true) as r`),
    );
    expect(await estadoPago(abandonado.pedido)).toBe('EXPIRADO');
    expect(await stockDe(sql, abandonado.platano)).toBe('10.000');
  });
});

describe('preparar_pago y registrar_preferencia (FR-003, FR-010)', () => {
  it('FR-003 devuelve los datos de la preferencia; la primera preferencia guardada gana', async () => {
    const e = await crearConPago();
    const r = ok(
      await llamar<Json>(
        sql`select preparar_pago(${e.pedido}::uuid, ${e.cliente}::uuid, '{}'::jsonb) as r`,
      ),
    );
    expect(r).toMatchObject({
      resultado: 'OK',
      total_cents: 1250,
      shipping_cents: 500,
      preferencia: null,
    });
    expect(r.subpedidos).toHaveLength(2);

    const a = ok(
      await llamar<Json>(
        sql`select registrar_preferencia(${e.pedido}::uuid, 'pref-A', 'http://i/A', 'http://s/A', '{}'::jsonb) as r`,
      ),
    );
    const b = ok(
      await llamar<Json>(
        sql`select registrar_preferencia(${e.pedido}::uuid, 'pref-B', 'http://i/B', 'http://s/B', '{}'::jsonb) as r`,
      ),
    );
    expect(a).toMatchObject({ id: 'pref-A', reutilizada: false });
    expect(b).toMatchObject({ id: 'pref-A', reutilizada: true });
    const otra = ok(
      await llamar<{ preferencia: { id: string } }>(
        sql`select preparar_pago(${e.pedido}::uuid, ${e.cliente}::uuid, '{}'::jsonb) as r`,
      ),
    );
    expect(otra.preferencia.id).toBe('pref-A');
  });

  it('RB-01 un pedido ajeno o inexistente responde NO_ENCONTRADO', async () => {
    const e = await crearConPago();
    expect(
      fallo(
        await llamar(
          sql`select preparar_pago(${e.pedido}::uuid, ${e.otro}::uuid, '{}'::jsonb) as r`,
        ),
      ).codigo,
    ).toBe('NO_ENCONTRADO');
    expect(
      fallo(
        await llamar(
          sql`select preparar_pago(${randomUUID()}::uuid, ${e.cliente}::uuid, '{}'::jsonb) as r`,
        ),
      ).codigo,
    ).toBe('NO_ENCONTRADO');
  });

  it('FR-011 un pedido vencido se expira al pedir el pago y se informa EXPIRADO (la expiración se confirma)', async () => {
    const e = await crearConPago();
    await vencer(e.pedido);
    const r = ok(
      await llamar<Json>(
        sql`select preparar_pago(${e.pedido}::uuid, ${e.cliente}::uuid, '{}'::jsonb) as r`,
      ),
    );
    expect(r.resultado).toBe('EXPIRADO');
    expect(await estadoPago(e.pedido)).toBe('EXPIRADO');
    expect(await stockDe(sql, e.platano)).toBe('10.000');
  });

  it('FR-018 un pedido ya pagado no es pagable', async () => {
    const e = await crearConPago();
    ok(await registrarPago(e, { id: idPago() }));
    const r = ok(
      await llamar<Json>(
        sql`select preparar_pago(${e.pedido}::uuid, ${e.cliente}::uuid, '{}'::jsonb) as r`,
      ),
    );
    expect(r).toMatchObject({ resultado: 'NO_PAGABLE', estado_pago: 'PAGADO' });
  });
});

describe('registrar_pago: matriz de decisión (FR-007, FR-008, FR-009)', () => {
  it('FR-007 aprobado con monto y moneda correctos → PAGADO, una vez; repetirlo no cambia nada', async () => {
    const e = await crearConPago();
    const id = idPago();
    expect(ok(await registrarPago(e, { id }))).toMatchObject({
      resultado: 'APLICADO',
      estado_pago: 'PAGADO',
      cambio: true,
    });
    expect(ok(await registrarPago(e, { id }))).toMatchObject({
      resultado: 'SIN_CAMBIO',
      cambio: false,
    });
    expect(await estadoPago(e.pedido)).toBe('PAGADO');
    expect(await sql`select 1 from payments where mp_payment_id = ${id}`).toHaveLength(1);
  });

  it('FR-007 monto o moneda incorrectos → incidencia, el pedido sigue pendiente', async () => {
    const e = await crearConPago();
    expect(ok(await registrarPago(e, { id: idPago(), monto: 100 }))).toMatchObject({
      resultado: 'INCIDENCIA',
    });
    expect(ok(await registrarPago(e, { id: idPago(), moneda: 'USD' }))).toMatchObject({
      resultado: 'INCIDENCIA',
    });
    expect(await estadoPago(e.pedido)).toBe('PENDIENTE_PAGO');
    const [a] = await sql<
      { n: string }[]
    >`select count(*)::text as n from audit_log where action = 'PAGO_INCIDENCIA' and entity_id = ${e.pedido}`;
    expect(a!.n).toBe('2');
  });

  it('FR-007 una referencia a un pedido inexistente es una incidencia sin estado que cambiar', async () => {
    const r = ok(
      await llamar<RespuestaPago>(sql`
        select registrar_pago(${randomUUID()}::uuid, ${idPago()}, 'approved', null, 100::bigint, 'PEN', now(), '{}'::jsonb) as r`),
    );
    expect(r.resultado).toBe('INCIDENCIA');
  });

  it('rechazado → RECHAZADO_PAGO; el reintento aprobado → PAGADO', async () => {
    const e = await crearConPago();
    expect(ok(await registrarPago(e, { id: idPago(), status: 'rejected' }))).toMatchObject({
      estado_pago: 'RECHAZADO_PAGO',
    });
    expect(ok(await registrarPago(e, { id: idPago() }))).toMatchObject({ estado_pago: 'PAGADO' });
  });

  it('pendiente no cambia el estado; tras un rechazo reabre el pago; luego aprobado → PAGADO', async () => {
    const e = await crearConPago();
    expect(ok(await registrarPago(e, { id: idPago(), status: 'in_process' }))).toMatchObject({
      estado_pago: 'PENDIENTE_PAGO',
    });
    ok(await registrarPago(e, { id: idPago(), status: 'rejected' }));
    expect(await estadoPago(e.pedido)).toBe('RECHAZADO_PAGO');
    expect(ok(await registrarPago(e, { id: idPago(), status: 'pending' }))).toMatchObject({
      estado_pago: 'PENDIENTE_PAGO',
    });
    const mismo = idPago();
    ok(await registrarPago(e, { id: mismo, status: 'pending' }));
    expect(ok(await registrarPago(e, { id: mismo, status: 'approved' }))).toMatchObject({
      estado_pago: 'PAGADO',
    });
  });

  it('el rechazo de otro intento no revierte un pedido ya PAGADO', async () => {
    const e = await crearConPago();
    ok(await registrarPago(e, { id: idPago() }));
    ok(await registrarPago(e, { id: idPago(), status: 'rejected' }));
    expect(await estadoPago(e.pedido)).toBe('PAGADO');
  });

  it('FR-009 un segundo pago aprobado en un pedido PAGADO → reembolso total del duplicado', async () => {
    const e = await crearConPago();
    ok(await registrarPago(e, { id: idPago() }));
    const r = ok(await registrarPago(e, { id: idPago() }));
    expect(r.resultado).toBe('DUPLICADO');
    expect(await estadoPago(e.pedido)).toBe('PAGADO');
    const [reembolso] = await sql<{ tipo: string; monto: string; estado: string }[]>`
      select type as tipo, amount_cents::text as monto, status as estado from refunds where id = ${r.reembolso_id!}`;
    expect(reembolso).toEqual({ tipo: 'DUPLICADO', monto: '1250', estado: 'SOLICITADO' });
    // La misma notificación de nuevo no crea otro reembolso.
    const [{ n }] = await sql<
      { n: string }[]
    >`select count(*)::text as n from refunds where order_id = ${e.pedido}`;
    expect(n).toBe('1');
  });

  it('FR-009 pago aprobado en un pedido EXPIRADO → reembolso TOTAL; al completarse queda REEMBOLSADO', async () => {
    const e = await crearConPago();
    await vencer(e.pedido);
    ok(await llamar(sql`select expirar_pedidos_no_pagados() as r`));
    expect(await estadoPago(e.pedido)).toBe('EXPIRADO');
    const r = ok(await registrarPago(e, { id: idPago() }));
    expect(r.resultado).toBe('TARDIO');
    expect(await estadoPago(e.pedido)).toBe('EXPIRADO');
    const completado = ok(
      await llamar<Json>(
        sql`select completar_reembolso(${r.reembolso_id!}::uuid, 'ref-1', '{}'::jsonb) as r`,
      ),
    );
    expect(completado.estado_pago).toBe('REEMBOLSADO');
    expect(await estadoPago(e.pedido)).toBe('REEMBOLSADO');
  });

  it('FR-011 vencido por reloj pero sin barrer: aprobado dentro del plazo vale; fuera de plazo se expira y reembolsa', async () => {
    const enTiempo = await crearConPago();
    await vencer(enTiempo.pedido, 10);
    const dentro = new Date(Date.now() - 12 * 60_000).toISOString();
    expect(ok(await registrarPago(enTiempo, { id: idPago(), aprobadoEn: dentro }))).toMatchObject({
      estado_pago: 'PAGADO',
    });

    const tarde = await crearConPago();
    await vencer(tarde.pedido, 10);
    const r = ok(
      await registrarPago(tarde, { id: idPago(), aprobadoEn: new Date().toISOString() }),
    );
    expect(r.resultado).toBe('TARDIO');
    expect(await estadoPago(tarde.pedido)).toBe('EXPIRADO');
    expect(await stockDe(sql, tarde.platano)).toBe('10.000');
  });

  it('un pago aprobado tras la cancelación del cliente → reembolso total', async () => {
    const e = await crearConPago();
    const c = ok(
      await llamar<Json>(
        sql`select cancelar_pedido_no_pagado(${e.pedido}::uuid, ${e.cliente}::uuid, '{}'::jsonb) as r`,
      ),
    );
    expect(c).toMatchObject({ resultado: 'OK', estado_pago: 'EXPIRADO' });
    expect(ok(await registrarPago(e, { id: idPago() })).resultado).toBe('TARDIO');
  });

  it('FR-007 un pedido NO_APLICA nunca se cobró: un pago aprobado es una incidencia', async () => {
    const categoria = await insertarCategoria(sql);
    const cliente = await insertarUsuario(sql, 'CLIENTE');
    const puesto = await insertarPuesto(sql);
    const producto = await insertarProducto(sql, puesto.id, categoria);
    const { order_id } = ok(
      await llamar<{ order_id: string }>(sql`
        select crear_pedido(${cliente}::uuid, ${randomUUID()}::uuid, ${sql.json([{ product_id: producto, quantity: '1.000' }])}::jsonb) as r`),
    );
    expect(
      ok(await registrarPago({ pedido: order_id, total: 350 }, { id: idPago() })).resultado,
    ).toBe('INCIDENCIA');
  });
});

describe('expiración y cancelación (FR-011, FR-022)', () => {
  it('FR-011 el barrido expira los vencidos, devuelve el stock con movimientos y no repite', async () => {
    const e = await crearConPago();
    const vigente = await crearConPago();
    await vencer(e.pedido);
    expect(await stockDe(sql, e.platano)).toBe('9.000');
    const n = ok(await llamar<number>(sql`select expirar_pedidos_no_pagados() as r`));
    expect(Number(n)).toBeGreaterThanOrEqual(1);
    expect(await estadoPago(e.pedido)).toBe('EXPIRADO');
    expect(await estadoPago(vigente.pedido)).toBe('PENDIENTE_PAGO');
    expect(await stockDe(sql, e.platano)).toBe('10.000');
    expect(await stockDe(sql, e.palta)).toBe('12.000');
    const subs = await sql<
      { status: string; reason: string }[]
    >`select status, reason from sub_orders where order_id = ${e.pedido}`;
    expect(subs).toEqual([
      { status: 'CANCELADO', reason: 'Pago no realizado' },
      { status: 'CANCELADO', reason: 'Pago no realizado' },
    ]);
    // Segundo barrido: ya no hay nada que devolver.
    await sql`select expirar_pedidos_no_pagados()`;
    expect(await stockDe(sql, e.platano)).toBe('10.000');
    const [m] = await sql<
      { n: string }[]
    >`select count(*)::text as n from stock_movements where type = 'DEVOLUCION' and sub_order_id = ${e.subA}`;
    expect(m!.n).toBe('1');
  });

  it('FR-022 cancelar un pedido sin pagar: subpedidos CANCELADO con motivo del cliente, stock devuelto, sin reembolso', async () => {
    const e = await crearConPago();
    const r = ok(
      await llamar<Json>(
        sql`select cancelar_pedido_no_pagado(${e.pedido}::uuid, ${e.cliente}::uuid, '{}'::jsonb) as r`,
      ),
    );
    expect(r).toMatchObject({ resultado: 'OK' });
    expect(await estadoPago(e.pedido)).toBe('EXPIRADO');
    const subs = await sql<
      { reason: string }[]
    >`select reason from sub_orders where order_id = ${e.pedido}`;
    expect(subs.every((s) => s.reason === 'Cancelado por el cliente')).toBe(true);
    expect(await stockDe(sql, e.platano)).toBe('10.000');
    expect(await sql`select 1 from refunds where order_id = ${e.pedido}`).toHaveLength(0);
    // Idempotente; un pedido pagado no se cancela así; ajeno → NO_ENCONTRADO.
    expect(
      ok(
        await llamar<Json>(
          sql`select cancelar_pedido_no_pagado(${e.pedido}::uuid, ${e.cliente}::uuid, '{}'::jsonb) as r`,
        ),
      ),
    ).toMatchObject({ resultado: 'OK' });
    expect(
      fallo(
        await llamar(
          sql`select cancelar_pedido_no_pagado(${e.pedido}::uuid, ${e.otro}::uuid, '{}'::jsonb) as r`,
        ),
      ).codigo,
    ).toBe('NO_ENCONTRADO');
    const pagado = await crearConPago();
    ok(await registrarPago(pagado, { id: idPago() }));
    expect(
      ok(
        await llamar<Json>(
          sql`select cancelar_pedido_no_pagado(${pagado.pedido}::uuid, ${pagado.cliente}::uuid, '{}'::jsonb) as r`,
        ),
      ),
    ).toMatchObject({ resultado: 'NO_PAGABLE' });
  });
});

describe('cambiar_estado_subpedido v2 y reembolsos (FR-012 a FR-016)', () => {
  it('FR-012 el comerciante no actúa sobre un pedido sin pagar (404) y sí tras pagar', async () => {
    const e = await crearConPago();
    expect(
      fallo(await cambiarEstadoSql(sql, e.subA, e.comercianteA, 'COMERCIANTE', 'MARCAR_LISTO'))
        .codigo,
    ).toBe('NO_ENCONTRADO');
    ok(await registrarPago(e, { id: idPago() }));
    expect(
      ok(await cambiarEstadoSql(sql, e.subA, e.comercianteA, 'COMERCIANTE', 'MARCAR_LISTO')),
    ).toMatchObject({ estado: 'LISTO' });
  });

  it('FR-013 PENDIENTE → LISTO directo, ACEPTADO opcional y rechazo desde ACEPTADO', async () => {
    const e = await crearConPago();
    ok(await registrarPago(e, { id: idPago() }));
    ok(await cambiarEstadoSql(sql, e.subA, e.comercianteA, 'COMERCIANTE', 'ACEPTAR'));
    expect(
      ok(
        await cambiarEstadoSql(
          sql,
          e.subA,
          e.comercianteA,
          'COMERCIANTE',
          'RECHAZAR',
          'Sin producto hoy',
        ),
      ),
    ).toMatchObject({ estado: 'RECHAZADO' });
    expect(
      ok(await cambiarEstadoSql(sql, e.subB, e.comercianteB, 'COMERCIANTE', 'MARCAR_LISTO')),
    ).toMatchObject({ estado: 'LISTO' });
  });

  it('FR-018 el cliente no cancela un subpedido de un pedido sin pagar (PEDIDO_SIN_PAGAR)', async () => {
    const e = await crearConPago();
    const r = fallo(await cambiarEstadoSql(sql, e.subA, e.cliente, 'CLIENTE', 'CANCELAR'));
    expect(r.codigo).toBe('OPERACION_NO_PERMITIDA');
    expect(r.detalle).toMatchObject({ regla: 'PEDIDO_SIN_PAGAR' });
  });

  it('FR-014 FR-015 rechazar un subpedido pagado crea el reembolso de su subtotal; el último suma el envío', async () => {
    const e = await crearConPago();
    ok(await registrarPago(e, { id: idPago() }));
    const primero = ok(
      await cambiarEstadoSql(
        sql,
        e.subA,
        e.comercianteA,
        'COMERCIANTE',
        'RECHAZAR',
        'Sin producto hoy',
      ),
    );
    const reembolsos1 = (primero as unknown as { reembolsos: string[] }).reembolsos;
    expect(reembolsos1).toHaveLength(1);
    const [r1] = await sql<{ tipo: string; monto: string; sub: string }[]>`
      select type as tipo, amount_cents::text as monto, sub_order_id::text as sub from refunds where id = ${reembolsos1[0]!}`;
    expect(r1).toEqual({ tipo: 'SUBPEDIDO', monto: '350', sub: e.subA });
    ok(
      await llamar(
        sql`select completar_reembolso(${reembolsos1[0]!}::uuid, 'ref-A', '{}'::jsonb) as r`,
      ),
    );
    expect(await estadoPago(e.pedido)).toBe('REEMBOLSADO_PARCIAL');

    const segundo = ok(
      await cambiarEstadoSql(
        sql,
        e.subB,
        e.comercianteB,
        'COMERCIANTE',
        'RECHAZAR',
        'Sin producto hoy',
      ),
    );
    const reembolsos2 = (segundo as unknown as { reembolsos: string[] }).reembolsos;
    expect(reembolsos2).toHaveLength(2);
    const tipos = await sql<{ tipo: string; monto: string }[]>`
      select type as tipo, amount_cents::text as monto from refunds where id = any(${reembolsos2}::uuid[]) order by type`;
    expect(tipos).toEqual([
      { tipo: 'ENVIO', monto: '500' },
      { tipo: 'SUBPEDIDO', monto: '400' },
    ]);
    for (const [i, id] of reembolsos2.entries()) {
      ok(
        await llamar(
          sql`select completar_reembolso(${id}::uuid, ${`ref-B${i}`}, '{}'::jsonb) as r`,
        ),
      );
    }
    expect(await estadoPago(e.pedido)).toBe('REEMBOLSADO');
    const [suma] = await sql<
      { s: string }[]
    >`select sum(amount_cents)::text as s from refunds where order_id = ${e.pedido} and status = 'COMPLETADO'`;
    expect(suma!.s).toBe('1250');
  });

  it('FR-014 el cliente cancela un subpedido PENDIENTE de un pedido pagado: reembolso del subtotal', async () => {
    const e = await crearConPago();
    ok(await registrarPago(e, { id: idPago() }));
    const r = ok(await cambiarEstadoSql(sql, e.subB, e.cliente, 'CLIENTE', 'CANCELAR'));
    expect((r as unknown as { reembolsos: string[] }).reembolsos).toHaveLength(1);
    expect(await stockDe(sql, e.palta)).toBe('12.000');
  });

  it('FR-015 un pedido NO_APLICA no genera reembolsos al rechazar', async () => {
    const categoria = await insertarCategoria(sql);
    const cliente = await insertarUsuario(sql, 'CLIENTE');
    const puesto = await insertarPuesto(sql);
    const producto = await insertarProducto(sql, puesto.id, categoria);
    const { order_id } = ok(
      await llamar<{ order_id: string }>(
        sql`select crear_pedido(${cliente}::uuid, ${randomUUID()}::uuid, ${sql.json([{ product_id: producto, quantity: '1.000' }])}::jsonb) as r`,
      ),
    );
    const [sub] = await subpedidosDe(sql, order_id);
    const r = ok(
      await cambiarEstadoSql(
        sql,
        sub!.id,
        puesto.comercianteId,
        'COMERCIANTE',
        'RECHAZAR',
        'Sin producto hoy',
      ),
    );
    expect((r as unknown as { reembolsos: string[] }).reembolsos).toEqual([]);
  });

  it('FR-016 fallar_reembolso lo deja FALLIDO con código sanitizado; reintentar_reembolso solo el admin y con la misma clave', async () => {
    const e = await crearConPago();
    ok(await registrarPago(e, { id: idPago() }));
    const r = ok(
      await cambiarEstadoSql(
        sql,
        e.subA,
        e.comercianteA,
        'COMERCIANTE',
        'RECHAZAR',
        'Sin producto hoy',
      ),
    );
    const id = (r as unknown as { reembolsos: string[] }).reembolsos[0]!;
    const [antes] = await sql<
      { clave: string }[]
    >`select idempotency_key::text as clave from refunds where id = ${id}`;
    await sql`select fallar_reembolso(${id}::uuid, 'texto libre del proveedor con espacios', '{}'::jsonb)`;
    const [f] = await sql<{ estado: string; codigo: string; intentos: number }[]>`
      select status as estado, error_code as codigo, attempts as intentos from refunds where id = ${id}`;
    expect(f).toEqual({ estado: 'FALLIDO', codigo: 'ERROR', intentos: 1 });

    expect(
      fallo(
        await llamar(
          sql`select reintentar_reembolso(${id}::uuid, ${e.cliente}::uuid, '{}'::jsonb) as r`,
        ),
      ).codigo,
    ).toBe('ACCESO_DENEGADO');
    ok(
      await llamar(
        sql`select reintentar_reembolso(${id}::uuid, ${e.admin}::uuid, '{}'::jsonb) as r`,
      ),
    );
    const [d] = await sql<
      { estado: string; clave: string }[]
    >`select status as estado, idempotency_key::text as clave from refunds where id = ${id}`;
    expect(d).toEqual({ estado: 'SOLICITADO', clave: antes!.clave });
    // Un segundo reintento inmediato (SOLICITADO reciente) no es válido; uno ya COMPLETADO tampoco.
    expect(
      fallo(
        await llamar(
          sql`select reintentar_reembolso(${id}::uuid, ${e.admin}::uuid, '{}'::jsonb) as r`,
        ),
      ).codigo,
    ).toBe('TRANSICION_INVALIDA');
    ok(await llamar(sql`select completar_reembolso(${id}::uuid, 'ref-ok', '{}'::jsonb) as r`));
    expect(
      fallo(
        await llamar(
          sql`select reintentar_reembolso(${id}::uuid, ${e.admin}::uuid, '{}'::jsonb) as r`,
        ),
      ).codigo,
    ).toBe('TRANSICION_INVALIDA');
    // completar de nuevo es idempotente; fallar sobre un COMPLETADO no lo revierte.
    ok(await llamar(sql`select completar_reembolso(${id}::uuid, 'ref-otro', '{}'::jsonb) as r`));
    await sql`select fallar_reembolso(${id}::uuid, 'ERROR', '{}'::jsonb)`;
    const [c] = await sql<
      { estado: string; ref: string }[]
    >`select status as estado, mp_refund_id as ref from refunds where id = ${id}`;
    expect(c).toEqual({ estado: 'COMPLETADO', ref: 'ref-ok' });
  });

  it('FR-015 la suma de reembolsos de un pago nunca excede lo pagado (REEMBOLSO_EXCEDE_PAGO)', async () => {
    const e = await crearConPago();
    const pago = ok(await registrarPago(e, { id: idPago() }));
    expect(pago.estado_pago).toBe('PAGADO');
    const [p] = await sql<{ id: string }[]>`select id from payments where order_id = ${e.pedido}`;
    ok(
      await llamar(
        sql`select crear_reembolso(${e.pedido}::uuid, null, ${p!.id}::uuid, 'DUPLICADO', 1250::bigint, null, '{}'::jsonb) as r`,
      ),
    );
    const r = fallo(
      await llamar(
        sql`select crear_reembolso(${e.pedido}::uuid, null, ${p!.id}::uuid, 'DUPLICADO', 1::bigint, null, '{}'::jsonb) as r`,
      ),
    );
    expect(r.codigo).toBe('OPERACION_NO_PERMITIDA');
    expect(r.detalle).toMatchObject({ regla: 'REEMBOLSO_EXCEDE_PAGO' });
  });
});

describe('auditoría desde SQL (FR-021)', () => {
  it('FR-021 las acciones de pago escritas por SQL cumplen la forma de DETALLES_POR_ACCION', async () => {
    const e = await crearConPago();
    await llamar(
      sql`select registrar_preferencia(${e.pedido}::uuid, 'pref-x', 'http://i', 'http://s', '{}'::jsonb) as r`,
    );
    ok(await registrarPago(e, { id: idPago(), monto: 1 }));
    ok(await registrarPago(e, { id: idPago() }));
    ok(await registrarPago(e, { id: idPago() }));
    const r = ok(
      await cambiarEstadoSql(
        sql,
        e.subA,
        e.comercianteA,
        'COMERCIANTE',
        'RECHAZAR',
        'Sin producto hoy',
      ),
    );
    const id = (r as unknown as { reembolsos: string[] }).reembolsos[0]!;
    await sql`select fallar_reembolso(${id}::uuid, 'ERROR', '{}'::jsonb)`;
    await sql`select reintentar_reembolso(${id}::uuid, ${e.admin}::uuid, '{}'::jsonb)`;
    await sql`select completar_reembolso(${id}::uuid, 'ref-1', '{}'::jsonb)`;
    const filas = await sql<{ action: string; details: unknown }[]>`
      select action, details from audit_log
       where action in ('PAGO_PREFERENCIA_CREADA', 'PAGO_APROBADO', 'PAGO_INCIDENCIA', 'PAGO_DUPLICADO',
                        'REEMBOLSO_SOLICITADO', 'REEMBOLSO_FALLIDO', 'REEMBOLSO_REINTENTADO', 'REEMBOLSO_COMPLETADO')
         and (details ->> 'pedidoId' = ${e.pedido})`;
    const acciones = new Set(filas.map((f) => f.action));
    for (const a of [
      'PAGO_PREFERENCIA_CREADA',
      'PAGO_APROBADO',
      'PAGO_INCIDENCIA',
      'PAGO_DUPLICADO',
      'REEMBOLSO_SOLICITADO',
      'REEMBOLSO_FALLIDO',
      'REEMBOLSO_REINTENTADO',
      'REEMBOLSO_COMPLETADO',
    ]) {
      expect(acciones, a).toContain(a);
    }
    for (const f of filas) {
      expect(
        () => validarDetalles(f.action as AccionAuditoria, f.details as Record<string, unknown>),
        f.action,
      ).not.toThrow();
    }
  });

  it('FR-021 el barrido y la cancelación se auditan con details válidos (actor nulo = sistema)', async () => {
    const e = await crearConPago();
    await vencer(e.pedido);
    await sql`select expirar_pedidos_no_pagados()`;
    const c = await crearConPago();
    await sql`select cancelar_pedido_no_pagado(${c.pedido}::uuid, ${c.cliente}::uuid, '{}'::jsonb)`;
    const filas = await sql<{ action: string; details: unknown; actor_id: string | null }[]>`
      select action, details, actor_id::text from audit_log
       where action in ('PEDIDO_EXPIRADO', 'PEDIDO_CANCELADO_SIN_PAGO') and details ->> 'pedidoId' in (${e.pedido}, ${c.pedido})`;
    expect(filas.map((f) => f.action).sort()).toEqual([
      'PEDIDO_CANCELADO_SIN_PAGO',
      'PEDIDO_EXPIRADO',
    ]);
    expect(filas.find((f) => f.action === 'PEDIDO_EXPIRADO')!.actor_id).toBeNull();
    for (const f of filas)
      expect(() =>
        validarDetalles(f.action as AccionAuditoria, f.details as Record<string, unknown>),
      ).not.toThrow();
  });
});

describe('equivalencia dominio ↔ SQL de la matriz de pagos (FR-005)', () => {
  const ESTADOS_PROVEEDOR: EstadoPagoProveedor[] = [
    'approved',
    'rejected',
    'cancelled',
    'pending',
    'in_process',
    'refunded',
  ];

  it('FR-005 registrar_pago hace lo mismo que decidirPago en todas las combinaciones de estado × pago × plazo × monto', async () => {
    const divergencias: string[] = [];
    let casos = 0;
    for (const estado of ESTADOS_PAGO) {
      for (const status of ESTADOS_PROVEEDOR) {
        for (const vencido of [false, true]) {
          for (const montoOk of [true, false]) {
            for (const aprobadoTarde of status === 'approved' && vencido
              ? [false, true]
              : [false]) {
              const e = await crearConPago();
              const minutos = vencido ? -10 : 20;
              await sql`update orders set payment_status = ${estado},
                          payment_expires_at = case when ${estado} = 'NO_APLICA' then null else now() + make_interval(mins => ${minutos}) end
                        where id = ${e.pedido}`;
              const venceEn = (
                await sql<
                  { v: Date | null }[]
                >`select payment_expires_at as v from orders where id = ${e.pedido}`
              )[0]!.v;
              // Fuera de plazo = 1 min después del vencimiento; dentro = 1 min antes.
              const aprobadoEn =
                status === 'approved' && venceEn
                  ? new Date(venceEn.getTime() + (aprobadoTarde ? 60_000 : -60_000))
                  : new Date();
              const monto = montoOk ? e.total : e.total - 1;
              const decision = decidirPago({
                estado: estado as EstadoPago,
                totalCents: e.total,
                venceEnMs: venceEn ? venceEn.getTime() : null,
                ahoraMs: Date.now(),
                pago: {
                  status,
                  montoCents: monto,
                  moneda: 'PEN',
                  aprobadoEnMs: aprobadoEn.getTime(),
                },
              });
              const r = ok(
                await registrarPago(e, {
                  id: idPago(),
                  status,
                  monto,
                  aprobadoEn: aprobadoEn.toISOString(),
                }),
              );
              const despues = await estadoPago(e.pedido);
              const [fila] = await sql<
                { n: string }[]
              >`select count(*)::text as n from refunds where order_id = ${e.pedido}`;
              const reembolsos = Number(fila!.n);
              let esperadoEstado: string = estado;
              let esperaReembolso = false;
              switch (decision.tipo) {
                case 'APLICAR':
                  esperadoEstado = decision.nuevoEstado;
                  break;
                case 'RECHAZAR':
                  esperadoEstado = decision.nuevoEstado;
                  break;
                case 'REABRIR':
                  esperadoEstado = decision.nuevoEstado;
                  break;
                case 'EXPIRAR':
                  esperadoEstado = 'EXPIRADO';
                  break;
                case 'REEMBOLSAR':
                  esperaReembolso = true;
                  esperadoEstado = decision.expirarAntes ? 'EXPIRADO' : estado;
                  break;
                default:
                  break;
              }
              const etiqueta = `${estado} + ${status} + ${vencido ? 'vencido' : 'vigente'} + ${montoOk ? 'monto ok' : 'monto mal'}${aprobadoTarde ? ' + aprobado tarde' : ''}`;
              if (despues !== esperadoEstado)
                divergencias.push(
                  `${etiqueta}: SQL → ${despues}, dominio → ${esperadoEstado} (${decision.tipo})`,
                );
              if (reembolsos > 0 !== esperaReembolso)
                divergencias.push(
                  `${etiqueta}: reembolsos ${reembolsos}, dominio ${decision.tipo}`,
                );
              if (decision.tipo === 'INCIDENCIA' && r.resultado !== 'INCIDENCIA')
                divergencias.push(`${etiqueta}: resultado ${r.resultado}`);
              casos++;
            }
          }
        }
      }
    }
    console.info(`[FR-005] ${casos} combinaciones comparadas, ${divergencias.length} divergencias`);
    expect(divergencias).toEqual([]);
  }, 120_000);
});

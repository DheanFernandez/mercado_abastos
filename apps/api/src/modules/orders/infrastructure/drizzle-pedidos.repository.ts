import { Inject, Injectable } from '@nestjs/common';
import {
  ESTADOS_PAGO_VISIBLES_COMERCIANTE,
  type EstadoPago,
  type EstadoSubpedido,
  type ModoVenta,
} from '@mercado/shared';
import { and, desc, eq, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type {
  FiltroPagina,
  LineaPedido,
  PedidosRepository,
  ResultadoCotizacion,
  ResultadoCrear,
  ResultadoEstado,
} from '../application/ports/pedidos.repository.js';
import type { PedidoDetalle, SubpedidoDetalle } from '../domain/tipos.js';
import { traducirErrorFuncion } from './errores-funciones.js';
import { orderItems, orders, settlements, subOrders } from './schema.js';

type FilaPedido = typeof orders.$inferSelect & { marca: string };
type FilaSub = typeof subOrders.$inferSelect & { marca: string };

const MARCA_PEDIDO = sql<string>`${orders.createdAt}::text`.as('marca');
const MARCA_SUB = sql<string>`${subOrders.createdAt}::text`.as('marca');

/** El valor de una columna jsonb que devuelve `db.execute`: objeto o, según el driver, texto JSON. */
function comoObjeto<T>(valor: unknown): T {
  return (typeof valor === 'string' ? JSON.parse(valor) : valor) as T;
}

/**
 * Pedidos que el comerciante ve (spec 008, FR-012): los pagados (PAGADO, REEMBOLSADO_PARCIAL, NO_APLICA) y los
 * REEMBOLSADO que sí se pagaron (`paid_at`): conserva su historial. Un pedido nunca pagado no existe para él.
 */
const visibleParaComerciante = (): SQL =>
  or(
    inArray(orders.paymentStatus, [...ESTADOS_PAGO_VISIBLES_COMERCIANTE]),
    and(eq(orders.paymentStatus, 'REEMBOLSADO'), isNotNull(orders.paidAt)),
  )!;

const contextoJson = (ctx: ContextoPeticion) =>
  JSON.stringify({ ip: ctx.ip ?? '', requestId: ctx.requestId ?? '' });

@Injectable()
export class DrizzlePedidosRepository implements PedidosRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // ---------------------------------------------------------------- Escrituras: funciones SQL

  async crear(
    clienteId: string,
    clave: string,
    items: LineaPedido[],
    direccion: string,
    ctx: ContextoPeticion,
  ): Promise<ResultadoCrear> {
    const carga = JSON.stringify(
      items.map((i) => ({ product_id: i.productId, quantity: i.quantity })),
    );
    try {
      const filas = await this.db.execute<{ r: unknown }>(sql`
        select crear_pedido(${clienteId}::uuid, ${clave}::uuid, ${carga}::jsonb,
                            ${contextoJson(ctx)}::jsonb,
                            ${this.config.ENVIO_TARIFA_FIJA}::bigint, ${this.config.PAGO_EXPIRACION_MIN}::int,
                            ${this.config.PLATAFORMA_COMISION_PCT}::numeric,
                            ${this.config.MP_MODO === 'sandbox'}::boolean, ${direccion}::text) as r`);
      const r = comoObjeto<{ order_id: string; reutilizado: boolean }>(filas[0]?.r);
      return { pedidoId: r.order_id, reutilizado: r.reutilizado };
    } catch (error) {
      throw traducirErrorFuncion(error) ?? error;
    }
  }

  async cotizar(items: LineaPedido[]): Promise<ResultadoCotizacion> {
    const carga = JSON.stringify(
      items.map((i) => ({ product_id: i.productId, quantity: i.quantity })),
    );
    try {
      // `cotizar_pedido` es STABLE: PostgreSQL le impide escribir; no bloquea filas ni reserva stock.
      const filas = await this.db.execute<{ r: unknown }>(sql`
        select cotizar_pedido(${carga}::jsonb, ${this.config.ENVIO_TARIFA_FIJA}::bigint) as r`);
      const r = comoObjeto<{
        puestos: {
          stall: { stallId: string; code: string; name: string; sectorName: string | null };
          itemCount: number;
          subtotalCents: number;
        }[];
        itemCount: number;
        subtotalCents: number;
        shippingCents: number;
        totalCents: number;
      }>(filas[0]?.r);
      return {
        puestos: r.puestos.map((p) => ({
          puesto: {
            puestoId: p.stall.stallId,
            codigo: p.stall.code,
            nombre: p.stall.name,
            sector: p.stall.sectorName,
          },
          items: p.itemCount,
          subtotalCentimos: p.subtotalCents,
        })),
        items: r.itemCount,
        subtotalCentimos: r.subtotalCents,
        envioCentimos: r.shippingCents,
        totalCentimos: r.totalCents,
      };
    } catch (error) {
      throw traducirErrorFuncion(error) ?? error;
    }
  }

  async cambiarEstado(datos: {
    subpedidoId: string;
    actorId: string;
    rol: 'CLIENTE' | 'COMERCIANTE';
    accion: string;
    motivo: string | null;
    pedidoId: string | null;
    ctx: ContextoPeticion;
  }): Promise<ResultadoEstado> {
    try {
      const filas = await this.db.execute<{ r: unknown }>(sql`
        select cambiar_estado_subpedido(${datos.subpedidoId}::uuid, ${datos.actorId}::uuid,
                                        ${datos.rol}, ${datos.accion}, ${datos.motivo},
                                        ${contextoJson(datos.ctx)}::jsonb,
                                        ${datos.pedidoId}::uuid) as r`);
      const r = comoObjeto<{
        subpedido_id: string;
        pedido_id: string;
        estado: EstadoSubpedido;
        reembolsos?: string[];
      }>(filas[0]?.r);
      return {
        subpedidoId: r.subpedido_id,
        pedidoId: r.pedido_id,
        estado: r.estado,
        reembolsos: r.reembolsos ?? [],
      };
    } catch (error) {
      throw traducirErrorFuncion(error) ?? error;
    }
  }

  // ---------------------------------------------------------------- Lecturas

  async buscarDeCliente(pedidoId: string, clienteId: string): Promise<PedidoDetalle | null> {
    if (!esUuid(pedidoId)) return null;
    // Expiración perezosa (spec 008): un pedido vencido nunca se muestra como pagable.
    await this.db.execute(sql`select expirar_si_vencido(${pedidoId}::uuid)`);
    const filas = await this.db
      .select({ pedido: orders, marca: MARCA_PEDIDO })
      .from(orders)
      .where(and(eq(orders.id, pedidoId), eq(orders.customerId, clienteId)));
    return (
      (await this.hidratarPedidos(filas.map((f) => ({ ...f.pedido, marca: f.marca }))))[0] ?? null
    );
  }

  async listarDeCliente(clienteId: string, filtro: FiltroPagina): Promise<PedidoDetalle[]> {
    // Expiración perezosa acotada: sus pedidos vencidos salen ya como EXPIRADO.
    await this.db.execute(sql`select expirar_pedidos_no_pagados(50)`);
    const condiciones: SQL[] = [eq(orders.customerId, clienteId)];
    if (filtro.despues) {
      condiciones.push(
        sql`(${orders.createdAt}, ${orders.id}) < (${filtro.despues.marca}::timestamptz, ${filtro.despues.id}::uuid)`,
      );
    }
    return this.paginarPedidos(and(...condiciones), filtro.limite);
  }

  async listarTodos(filtro: FiltroPagina): Promise<PedidoDetalle[]> {
    const condiciones: SQL[] = [];
    if (filtro.despues) {
      condiciones.push(
        sql`(${orders.createdAt}, ${orders.id}) < (${filtro.despues.marca}::timestamptz, ${filtro.despues.id}::uuid)`,
      );
    }
    if (filtro.codigo) {
      // El código ya viene normalizado ("AYM-" + hasta 6 símbolos del alfabeto, sin comodines): completo = igualdad,
      // parcial = contiene.
      const cuerpo = filtro.codigo.slice(4);
      condiciones.push(
        cuerpo.length === 6
          ? eq(orders.code, filtro.codigo)
          : sql`${orders.code} LIKE ${'AYM-%' + cuerpo + '%'}`,
      );
    }
    return this.paginarPedidos(
      condiciones.length > 0 ? and(...condiciones) : undefined,
      filtro.limite,
    );
  }

  async listarSubpedidosDePuestos(
    puestoIds: string[],
    filtro: FiltroPagina & { estado?: EstadoSubpedido },
  ): Promise<SubpedidoDetalle[]> {
    if (puestoIds.length === 0) return [];
    // Spec 008 (FR-012): el comerciante solo ve subpedidos de pedidos pagados.
    const condiciones: SQL[] = [inArray(subOrders.stallId, puestoIds), visibleParaComerciante()];
    if (filtro.estado) condiciones.push(eq(subOrders.status, filtro.estado));
    if (filtro.despues) {
      condiciones.push(
        sql`(${subOrders.createdAt}, ${subOrders.id}) < (${filtro.despues.marca}::timestamptz, ${filtro.despues.id}::uuid)`,
      );
    }
    const filas = await this.db
      .select({ sub: subOrders, marca: MARCA_SUB })
      .from(subOrders)
      .innerJoin(orders, eq(orders.id, subOrders.orderId))
      .where(and(...condiciones))
      .orderBy(desc(subOrders.createdAt), desc(subOrders.id))
      .limit(filtro.limite);
    return this.hidratarSubpedidos(filas.map((f) => ({ ...f.sub, marca: f.marca })));
  }

  async buscarSubpedidoDePuestos(
    subpedidoId: string,
    puestoIds: string[],
    incluirNoPagados = false,
  ): Promise<SubpedidoDetalle | null> {
    if (!esUuid(subpedidoId) || puestoIds.length === 0) return null;
    const condiciones: SQL[] = [
      eq(subOrders.id, subpedidoId),
      inArray(subOrders.stallId, puestoIds),
    ];
    if (!incluirNoPagados) {
      condiciones.push(visibleParaComerciante());
    }
    const filas = await this.db
      .select({ sub: subOrders, marca: MARCA_SUB })
      .from(subOrders)
      .innerJoin(orders, eq(orders.id, subOrders.orderId))
      .where(and(...condiciones));
    return (
      (await this.hidratarSubpedidos(filas.map((f) => ({ ...f.sub, marca: f.marca }))))[0] ?? null
    );
  }

  // ---------------------------------------------------------------- Ayudas

  private async paginarPedidos(
    condicion: SQL | undefined,
    limite: number,
  ): Promise<PedidoDetalle[]> {
    const filas = await this.db
      .select({ pedido: orders, marca: MARCA_PEDIDO })
      .from(orders)
      .where(condicion)
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(limite);
    return this.hidratarPedidos(filas.map((f) => ({ ...f.pedido, marca: f.marca })));
  }

  /** Pedidos con sus subpedidos e ítems: tres consultas por lote, sin N+1. */
  private async hidratarPedidos(pedidos: FilaPedido[]): Promise<PedidoDetalle[]> {
    if (pedidos.length === 0) return [];
    const subs = await this.db
      .select({ sub: subOrders, marca: MARCA_SUB })
      .from(subOrders)
      .where(
        inArray(
          subOrders.orderId,
          pedidos.map((p) => p.id),
        ),
      )
      .orderBy(subOrders.stallCode);
    const detalles = await this.hidratarSubpedidos(
      subs.map((f) => ({ ...f.sub, marca: f.marca })),
      new Map(
        pedidos.map((p) => [
          p.id,
          { nombre: p.customerName, estadoPago: p.paymentStatus, codigo: p.code },
        ]),
      ),
    );
    return pedidos.map((p) => ({
      id: p.id,
      codigo: p.code,
      clienteId: p.customerId,
      nombreCliente: p.customerName,
      totalCentimos: p.totalCents,
      envioCentimos: p.shippingCents,
      estadoPago: p.paymentStatus as EstadoPago,
      expiraPagoEn: p.paymentExpiresAt,
      pagadoEn: p.paidAt,
      sandbox: this.config.MP_MODO === 'sandbox',
      metodoEntrega: 'RECOJO',
      direccionEntrega: p.deliveryAddress,
      pinEntrega:
        (p.paymentStatus === 'PAGADO' || p.paymentStatus === 'REEMBOLSADO_PARCIAL') &&
        p.deliveredAt === null
          ? p.deliveryPin
          : null,
      creadoEn: p.createdAt,
      marca: p.marca,
      subpedidos: detalles.filter((s) => s.pedidoId === p.id),
    }));
  }

  private async hidratarSubpedidos(
    subs: FilaSub[],
    pedidosInfo?: Map<string, { nombre: string; estadoPago: string; codigo: string }>,
  ): Promise<SubpedidoDetalle[]> {
    if (subs.length === 0) return [];
    const ids = subs.map((s) => s.id);
    const items = await this.db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.subOrderId, ids))
      .orderBy(orderItems.productName, orderItems.id);
    const liquidaciones = await this.db
      .select({ subId: settlements.subOrderId, monto: settlements.amountCents })
      .from(settlements)
      .where(inArray(settlements.subOrderId, ids));
    const liquidado = new Map(liquidaciones.map((l) => [l.subId, l.monto]));
    let clientes = pedidosInfo;
    if (!clientes) {
      const pedidos = await this.db
        .select({
          id: orders.id,
          nombre: orders.customerName,
          estadoPago: orders.paymentStatus,
          codigo: orders.code,
        })
        .from(orders)
        .where(inArray(orders.id, [...new Set(subs.map((s) => s.orderId))]));
      clientes = new Map(
        pedidos.map((p) => [
          p.id,
          { nombre: p.nombre, estadoPago: p.estadoPago, codigo: p.codigo },
        ]),
      );
    }
    return subs.map((s) => ({
      id: s.id,
      pedidoId: s.orderId,
      codigoPedido: clientes.get(s.orderId)?.codigo ?? '',
      puestoId: s.stallId,
      puestoCodigo: s.stallCode,
      puestoNombre: s.stallName,
      puestoSector: s.stallSectorName,
      estado: s.status as EstadoSubpedido,
      subtotalCentimos: s.subtotalCents,
      motivo: s.reason,
      nombreCliente: clientes.get(s.orderId)?.nombre ?? '',
      estadoPagoPedido: (clientes.get(s.orderId)?.estadoPago ?? 'NO_APLICA') as EstadoPago,
      montoLiquidadoCentimos: liquidado.get(s.id) ?? null,
      tiempos: {
        aceptadoEn: s.acceptedAt,
        listoEn: s.readyAt,
        recogidoEn: s.pickedUpAt,
        entregadoEn: s.deliveredAt,
      },
      creadoEn: s.createdAt,
      marca: s.marca,
      items: items
        .filter((i) => i.subOrderId === s.id)
        .map((i) => ({
          productoId: i.productId,
          nombre: i.productName,
          modoVenta: i.saleMode as ModoVenta,
          precioUnitarioCentimos: i.unitPriceCents,
          cantidad: i.quantity,
          subtotalCentimos: i.subtotalCents,
        })),
    }));
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const esUuid = (id: string): boolean => UUID.test(id);

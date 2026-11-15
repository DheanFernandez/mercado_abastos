import { Inject, Injectable } from '@nestjs/common';
import type { EstadoSubpedido, ModoVenta } from '@mercado/shared';
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type {
  FiltroPagina,
  LineaPedido,
  PedidosRepository,
  ResultadoCrear,
  ResultadoEstado,
} from '../application/ports/pedidos.repository.js';
import type { PedidoDetalle, SubpedidoDetalle } from '../domain/tipos.js';
import { traducirErrorFuncion } from './errores-funciones.js';
import { orderItems, orders, subOrders } from './schema.js';

type FilaPedido = typeof orders.$inferSelect & { marca: string };
type FilaSub = typeof subOrders.$inferSelect & { marca: string };

const MARCA_PEDIDO = sql<string>`${orders.createdAt}::text`.as('marca');
const MARCA_SUB = sql<string>`${subOrders.createdAt}::text`.as('marca');

/** El valor de una columna jsonb que devuelve `db.execute`: objeto o, según el driver, texto JSON. */
function comoObjeto<T>(valor: unknown): T {
  return (typeof valor === 'string' ? JSON.parse(valor) : valor) as T;
}

const contextoJson = (ctx: ContextoPeticion) =>
  JSON.stringify({ ip: ctx.ip ?? '', requestId: ctx.requestId ?? '' });

@Injectable()
export class DrizzlePedidosRepository implements PedidosRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  // ---------------------------------------------------------------- Escrituras: funciones SQL

  async crear(
    clienteId: string,
    clave: string,
    items: LineaPedido[],
    ctx: ContextoPeticion,
  ): Promise<ResultadoCrear> {
    const carga = JSON.stringify(
      items.map((i) => ({ product_id: i.productId, quantity: i.quantity })),
    );
    try {
      const filas = await this.db.execute<{ r: unknown }>(sql`
        select crear_pedido(${clienteId}::uuid, ${clave}::uuid, ${carga}::jsonb,
                            ${contextoJson(ctx)}::jsonb) as r`);
      const r = comoObjeto<{ order_id: string; reutilizado: boolean }>(filas[0]?.r);
      return { pedidoId: r.order_id, reutilizado: r.reutilizado };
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
      const r = comoObjeto<{ subpedido_id: string; pedido_id: string; estado: EstadoSubpedido }>(
        filas[0]?.r,
      );
      return { subpedidoId: r.subpedido_id, pedidoId: r.pedido_id, estado: r.estado };
    } catch (error) {
      throw traducirErrorFuncion(error) ?? error;
    }
  }

  // ---------------------------------------------------------------- Lecturas

  async buscarDeCliente(pedidoId: string, clienteId: string): Promise<PedidoDetalle | null> {
    if (!esUuid(pedidoId)) return null;
    const filas = await this.db
      .select({ pedido: orders, marca: MARCA_PEDIDO })
      .from(orders)
      .where(and(eq(orders.id, pedidoId), eq(orders.customerId, clienteId)));
    return (
      (await this.hidratarPedidos(filas.map((f) => ({ ...f.pedido, marca: f.marca }))))[0] ?? null
    );
  }

  async listarDeCliente(clienteId: string, filtro: FiltroPagina): Promise<PedidoDetalle[]> {
    const condiciones: SQL[] = [eq(orders.customerId, clienteId)];
    if (filtro.despues) {
      condiciones.push(
        sql`(${orders.createdAt}, ${orders.id}) < (${filtro.despues.marca}::timestamptz, ${filtro.despues.id}::uuid)`,
      );
    }
    return this.paginarPedidos(and(...condiciones), filtro.limite);
  }

  async listarTodos(filtro: FiltroPagina): Promise<PedidoDetalle[]> {
    const condicion = filtro.despues
      ? sql`(${orders.createdAt}, ${orders.id}) < (${filtro.despues.marca}::timestamptz, ${filtro.despues.id}::uuid)`
      : undefined;
    return this.paginarPedidos(condicion, filtro.limite);
  }

  async listarSubpedidosDePuestos(
    puestoIds: string[],
    filtro: FiltroPagina & { estado?: EstadoSubpedido },
  ): Promise<SubpedidoDetalle[]> {
    if (puestoIds.length === 0) return [];
    const condiciones: SQL[] = [inArray(subOrders.stallId, puestoIds)];
    if (filtro.estado) condiciones.push(eq(subOrders.status, filtro.estado));
    if (filtro.despues) {
      condiciones.push(
        sql`(${subOrders.createdAt}, ${subOrders.id}) < (${filtro.despues.marca}::timestamptz, ${filtro.despues.id}::uuid)`,
      );
    }
    const filas = await this.db
      .select({ sub: subOrders, marca: MARCA_SUB })
      .from(subOrders)
      .where(and(...condiciones))
      .orderBy(desc(subOrders.createdAt), desc(subOrders.id))
      .limit(filtro.limite);
    return this.hidratarSubpedidos(filas.map((f) => ({ ...f.sub, marca: f.marca })));
  }

  async buscarSubpedidoDePuestos(
    subpedidoId: string,
    puestoIds: string[],
  ): Promise<SubpedidoDetalle | null> {
    if (!esUuid(subpedidoId) || puestoIds.length === 0) return null;
    const filas = await this.db
      .select({ sub: subOrders, marca: MARCA_SUB })
      .from(subOrders)
      .where(and(eq(subOrders.id, subpedidoId), inArray(subOrders.stallId, puestoIds)));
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
      new Map(pedidos.map((p) => [p.id, p.customerName])),
    );
    return pedidos.map((p) => ({
      id: p.id,
      clienteId: p.customerId,
      nombreCliente: p.customerName,
      totalCentimos: p.totalCents,
      estadoPago: 'NO_APLICA',
      metodoEntrega: 'RECOJO',
      creadoEn: p.createdAt,
      marca: p.marca,
      subpedidos: detalles.filter((s) => s.pedidoId === p.id),
    }));
  }

  private async hidratarSubpedidos(
    subs: FilaSub[],
    nombres?: Map<string, string>,
  ): Promise<SubpedidoDetalle[]> {
    if (subs.length === 0) return [];
    const ids = subs.map((s) => s.id);
    const items = await this.db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.subOrderId, ids))
      .orderBy(orderItems.productName, orderItems.id);
    let clientes = nombres;
    if (!clientes) {
      const pedidos = await this.db
        .select({ id: orders.id, nombre: orders.customerName })
        .from(orders)
        .where(inArray(orders.id, [...new Set(subs.map((s) => s.orderId))]));
      clientes = new Map(pedidos.map((p) => [p.id, p.nombre]));
    }
    return subs.map((s) => ({
      id: s.id,
      pedidoId: s.orderId,
      puestoId: s.stallId,
      puestoCodigo: s.stallCode,
      puestoNombre: s.stallName,
      estado: s.status as EstadoSubpedido,
      subtotalCentimos: s.subtotalCents,
      motivo: s.reason,
      nombreCliente: clientes.get(s.orderId) ?? '',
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

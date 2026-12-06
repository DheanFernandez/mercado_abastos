import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_INTENTOS_PIN,
  PEDIDO_ATASCADO_HORAS,
  type EstadoSubpedido,
  type ModoVenta,
} from '@mercado/shared';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type { EntregasRepository } from '../application/ports/entregas.repository.js';
import type {
  DisponibleDetalle,
  EntregaDetalle,
  PedidoOperativoDetalle,
  ResultadoEntrega,
  ResumenEntregasRepartidor,
  ResumenOperativo,
} from '../domain/tipos-entrega.js';
import { traducirErrorFuncion } from './errores-funciones.js';
import { orderItems, orders, settlements, subOrders } from './schema.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const contextoJson = (ctx: ContextoPeticion) =>
  JSON.stringify({ ip: ctx.ip ?? '', requestId: ctx.requestId ?? '' });

function comoObjeto<T>(valor: unknown): T {
  return (typeof valor === 'string' ? JSON.parse(valor) : valor) as T;
}

/** Pedido pagado que todavía puede recibir repartidor: tiene algún subpedido sin recoger. */
const conSubpedidosPorRecoger = sql`exists (
  select 1 from sub_orders s where s.order_id = ${orders.id} and s.status in ('PENDIENTE', 'ACEPTADO', 'LISTO'))`;
const PAGADO = ['PAGADO', 'REEMBOLSADO_PARCIAL'];

type FilaPedido = typeof orders.$inferSelect;

@Injectable()
export class DrizzleEntregasRepository implements EntregasRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  maximoActivos(): number {
    return this.config.REPARTIDOR_MAX_ACTIVOS;
  }

  maximoIntentosPin(): number {
    return MAX_INTENTOS_PIN;
  }

  // ---------------------------------------------------------------- Escrituras: funciones SQL

  async tomar(pedidoId: string, repartidorId: string, ctx: ContextoPeticion): Promise<void> {
    await this.llamar(sql`
      select tomar_pedido(${pedidoId}::uuid, ${repartidorId}::uuid, ${this.maximoActivos()}::int,
                          ${contextoJson(ctx)}::jsonb) as r`);
  }

  async recoger(
    subpedidoId: string,
    pedidoId: string,
    repartidorId: string,
    ctx: ContextoPeticion,
  ): Promise<void> {
    await this.llamar(sql`
      select recoger_subpedido(${subpedidoId}::uuid, ${repartidorId}::uuid, ${pedidoId}::uuid,
                               ${contextoJson(ctx)}::jsonb) as r`);
  }

  async entregar(
    pedidoId: string,
    repartidorId: string,
    pin: string,
    ctx: ContextoPeticion,
  ): Promise<ResultadoEntrega> {
    const r = await this.llamar<{ resultado: string; intentos_restantes?: number }>(sql`
      select entregar_pedido(${pedidoId}::uuid, ${repartidorId}::uuid, ${pin}, ${this.maximoIntentosPin()}::int,
                             ${contextoJson(ctx)}::jsonb) as r`);
    if (r.resultado === 'PIN_INCORRECTO') {
      return { resultado: 'PIN_INCORRECTO', intentosRestantes: r.intentos_restantes ?? 0 };
    }
    if (r.resultado === 'BLOQUEADO') return { resultado: 'BLOQUEADO' };
    return { resultado: 'ENTREGADO' };
  }

  async liberar(pedidoId: string, adminId: string, ctx: ContextoPeticion): Promise<void> {
    await this.llamar(sql`
      select liberar_pedido(${pedidoId}::uuid, ${adminId}::uuid, ${contextoJson(ctx)}::jsonb) as r`);
  }

  async desbloquear(pedidoId: string, adminId: string, ctx: ContextoPeticion): Promise<void> {
    await this.llamar(sql`
      select desbloquear_entrega(${pedidoId}::uuid, ${adminId}::uuid, ${contextoJson(ctx)}::jsonb) as r`);
  }

  private async llamar<T = Record<string, unknown>>(consulta: SQL): Promise<T> {
    try {
      const filas = await this.db.execute<{ r: unknown }>(consulta);
      return comoObjeto<T>(filas[0]?.r);
    } catch (error) {
      throw traducirErrorFuncion(error) ?? error;
    }
  }

  // ---------------------------------------------------------------- Lecturas del repartidor

  async listarDisponibles(limite: number): Promise<DisponibleDetalle[]> {
    const pedidos = await this.db
      .select()
      .from(orders)
      .where(
        and(
          isNull(orders.courierId),
          inArray(orders.paymentStatus, PAGADO),
          conSubpedidosPorRecoger,
        ),
      )
      .orderBy(asc(orders.paidAt), asc(orders.id))
      .limit(limite);
    if (pedidos.length === 0) return [];
    const subs = await this.db
      .select()
      .from(subOrders)
      .where(
        and(
          inArray(
            subOrders.orderId,
            pedidos.map((p) => p.id),
          ),
          inArray(subOrders.status, ['PENDIENTE', 'ACEPTADO', 'LISTO', 'RECOGIDO']),
        ),
      )
      .orderBy(subOrders.stallCode);
    const sectores = await this.sectores(subs.map((s) => s.stallId));
    const cantidades = await this.cantidadesDeItems(subs.map((s) => s.id));
    return pedidos.map((p) => ({
      pedidoId: p.id,
      codigo: p.code,
      envioCentimos: p.shippingCents,
      pagadoEn: p.paidAt ?? p.createdAt,
      paradas: subs
        .filter((s) => s.orderId === p.id)
        .map((s) => ({
          puestoCodigo: s.stallCode,
          puestoNombre: s.stallName,
          sector: sectores.get(s.stallId) ?? '',
          cantidadItems: cantidades.get(s.id) ?? 0,
        })),
    }));
  }

  async listarDeRepartidor(repartidorId: string, limite: number): Promise<EntregaDetalle[]> {
    const pedidos = await this.db
      .select()
      .from(orders)
      .where(eq(orders.courierId, repartidorId))
      .orderBy(desc(orders.assignedAt), desc(orders.id))
      .limit(limite);
    return this.hidratar(pedidos);
  }

  async buscarDeRepartidor(pedidoId: string, repartidorId: string): Promise<EntregaDetalle | null> {
    if (!UUID.test(pedidoId)) return null;
    const pedidos = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, pedidoId), eq(orders.courierId, repartidorId)));
    return (await this.hidratar(pedidos))[0] ?? null;
  }

  async resumenDeRepartidor(repartidorId: string): Promise<ResumenEntregasRepartidor> {
    const [entregas] = await this.db
      .select({
        ganancia: sql<string>`coalesce(sum(${orders.shippingCents}), 0)::text`,
        entregados: sql<string>`count(*)::text`,
      })
      .from(orders)
      .where(and(eq(orders.courierId, repartidorId), isNotNull(orders.deliveredAt)));
    const [activos] = await this.db
      .select({ activos: sql<string>`count(*)::text` })
      .from(orders)
      .where(
        and(
          eq(orders.courierId, repartidorId),
          sql`exists (select 1 from sub_orders s where s.order_id = ${orders.id}
                        and s.status in ('PENDIENTE', 'ACEPTADO', 'LISTO', 'RECOGIDO'))`,
        ),
      );
    return {
      gananciaCentimos: Number(entregas?.ganancia ?? 0),
      entregados: Number(entregas?.entregados ?? 0),
      activos: Number(activos?.activos ?? 0),
    };
  }

  // ---------------------------------------------------------------- Resumen del admin

  async resumenOperativo(desde: Date, hasta: Date): Promise<ResumenOperativo> {
    const d = desde.toISOString();
    const h = hasta.toISOString();
    const porPuesto = await this.db
      .select({
        codigo: settlements.stallCode,
        nombre: sql<string>`max(${settlements.stallName})`,
        total: sql<string>`sum(${settlements.amountCents})::text`,
        n: sql<string>`count(*)::text`,
      })
      .from(settlements)
      .where(
        sql`${settlements.createdAt} >= ${d}::timestamptz and ${settlements.createdAt} < ${h}::timestamptz`,
      )
      .groupBy(settlements.stallId, settlements.stallCode)
      .orderBy(sql`sum(${settlements.amountCents}) desc`, settlements.stallCode);
    const porRepartidor = await this.db
      .select({
        id: orders.courierId,
        nombre: sql<string>`max(${orders.courierName})`,
        n: sql<string>`count(*)::text`,
        ganancia: sql<string>`sum(${orders.shippingCents})::text`,
      })
      .from(orders)
      .where(
        and(
          isNotNull(orders.courierId),
          sql`${orders.deliveredAt} >= ${d}::timestamptz and ${orders.deliveredAt} < ${h}::timestamptz`,
        ),
      )
      .groupBy(orders.courierId)
      .orderBy(sql`sum(${orders.shippingCents}) desc`);

    const operativo = (condicion: SQL) =>
      this.db
        .select({
          id: orders.id,
          codigo: orders.code,
          pagadoEn: sql<Date>`coalesce(${orders.paidAt}, ${orders.createdAt})`,
          repartidor: orders.courierName,
          envio: orders.shippingCents,
          horas: sql<string>`(extract(epoch from (now() - coalesce(${orders.paidAt}, ${orders.createdAt}))) / 3600)::text`,
          courier: orders.courierId,
          bloqueado: sql<boolean>`${orders.pinLockedAt} is not null`,
          conRecogidos: sql<boolean>`exists (select 1 from sub_orders s where s.order_id = ${orders.id}
                                            and s.status in ('RECOGIDO', 'ENTREGADO'))`,
        })
        .from(orders)
        .where(condicion)
        .orderBy(asc(orders.paidAt), asc(orders.id))
        .limit(100);
    const aOperativo = (
      f: Awaited<ReturnType<typeof operativo>>[number],
    ): PedidoOperativoDetalle => ({
      pedidoId: f.id,
      codigo: f.codigo,
      pagadoEn: new Date(f.pagadoEn),
      repartidorNombre: f.repartidor,
      envioCentimos: f.envio,
      horas: Math.floor(Number(f.horas)),
      puedeLiberar: f.courier !== null && !f.conRecogidos,
      bloqueado: f.bloqueado,
    });

    const pagadoVivo = and(inArray(orders.paymentStatus, PAGADO), conSubpedidosPorRecoger)!;
    const sinRepartidor = await operativo(and(pagadoVivo, isNull(orders.courierId))!);
    const atascados = await operativo(
      and(
        pagadoVivo,
        sql`coalesce(${orders.paidAt}, ${orders.createdAt}) < now() - make_interval(hours => ${PEDIDO_ATASCADO_HORAS})`,
      )!,
    );
    const bloqueados = await operativo(
      and(isNotNull(orders.pinLockedAt), isNull(orders.deliveredAt))!,
    );

    return {
      porPuesto: porPuesto.map((f) => ({
        puestoCodigo: f.codigo,
        puestoNombre: f.nombre,
        liquidadoCentimos: Number(f.total),
        subpedidos: Number(f.n),
      })),
      porRepartidor: porRepartidor.map((f) => ({
        repartidorId: f.id ?? '',
        repartidorNombre: f.nombre ?? '',
        entregados: Number(f.n),
        gananciaCentimos: Number(f.ganancia),
      })),
      sinRepartidor: sinRepartidor.map(aOperativo),
      atascados: atascados.map(aOperativo),
      bloqueados: bloqueados.map(aOperativo),
    };
  }

  // ---------------------------------------------------------------- Ayudas

  /** Pedidos con paradas, productos, sector y liquidación: cuatro consultas por lote, sin N+1. */
  private async hidratar(pedidos: FilaPedido[]): Promise<EntregaDetalle[]> {
    if (pedidos.length === 0) return [];
    const subs = await this.db
      .select()
      .from(subOrders)
      .where(
        inArray(
          subOrders.orderId,
          pedidos.map((p) => p.id),
        ),
      )
      .orderBy(subOrders.stallCode);
    const ids = subs.map((s) => s.id);
    const items =
      ids.length === 0
        ? []
        : await this.db
            .select()
            .from(orderItems)
            .where(inArray(orderItems.subOrderId, ids))
            .orderBy(orderItems.productName, orderItems.id);
    const liquidados =
      ids.length === 0
        ? []
        : await this.db
            .select({ id: settlements.subOrderId })
            .from(settlements)
            .where(inArray(settlements.subOrderId, ids));
    const liquidadoSet = new Set(liquidados.map((l) => l.id));
    const sectores = await this.sectores(subs.map((s) => s.stallId));

    return pedidos.map((p) => ({
      pedidoId: p.id,
      codigo: p.code,
      envioCentimos: p.shippingCents,
      asignadoEn: p.assignedAt ?? p.createdAt,
      entregadoEn: p.deliveredAt,
      clienteNombre: p.customerName,
      clienteTelefono: p.customerPhone ?? '',
      clienteDireccion: p.deliveryAddress,
      intentosPin: p.pinAttempts,
      bloqueado: p.pinLockedAt !== null,
      paradas: subs
        .filter((s) => s.orderId === p.id)
        .map((s) => ({
          subpedidoId: s.id,
          puestoCodigo: s.stallCode,
          puestoNombre: s.stallName,
          sector: sectores.get(s.stallId) ?? '',
          estado: s.status as EstadoSubpedido,
          montoLiquidacionCentimos: s.settlementCents,
          liquidado: liquidadoSet.has(s.id),
          items: items
            .filter((i) => i.subOrderId === s.id)
            .map((i) => ({
              nombre: i.productName,
              modoVenta: i.saleMode as ModoVenta,
              cantidad: i.quantity,
            })),
        })),
    }));
  }

  /** Sector de cada puesto, desde el contrato público de `market` (`v_puestos_publicos`). */
  private async sectores(stallIds: string[]): Promise<Map<string, string>> {
    const unicos = [...new Set(stallIds)];
    if (unicos.length === 0) return new Map();
    const filas = await this.db.execute<{ stall_id: string; sector_name: string }>(sql`
      select stall_id, sector_name from v_puestos_publicos
       where stall_id in (${sql.join(
         unicos.map((id) => sql`${id}::uuid`),
         sql`, `,
       )})`);
    return new Map(filas.map((f) => [f.stall_id, f.sector_name]));
  }

  private async cantidadesDeItems(subIds: string[]): Promise<Map<string, number>> {
    if (subIds.length === 0) return new Map();
    const filas = await this.db
      .select({ sub: orderItems.subOrderId, n: sql<string>`count(*)::text` })
      .from(orderItems)
      .where(inArray(orderItems.subOrderId, subIds))
      .groupBy(orderItems.subOrderId);
    return new Map(filas.map((f) => [f.sub, Number(f.n)]));
  }
}

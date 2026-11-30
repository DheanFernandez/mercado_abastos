import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { EstadoPago, EstadoReembolso, TipoReembolso } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type {
  DatosRegistrarPago,
  PagoDelPedido,
  PagosRepository,
  PreferenciaGuardada,
  ReembolsoAdminFila,
  ReembolsoParaEjecutar,
  ResultadoPreparar,
  ResultadoRegistrarPago,
} from '../application/ports/pagos.repository.js';
import { traducirErrorPago } from './errores-funciones.js';
import { payments, refunds } from './schema.js';

/** El valor de una columna jsonb que devuelve `db.execute`: objeto o, según el driver, texto JSON. */
function comoObjeto<T>(valor: unknown): T {
  return (typeof valor === 'string' ? JSON.parse(valor) : valor) as T;
}

const contextoJson = (ctx: ContextoPeticion) =>
  JSON.stringify({ ip: ctx.ip ?? '', requestId: ctx.requestId ?? '' });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface FilaReembolso {
  id: string;
  orderId: string;
  subOrderId: string | null;
  type: string;
  amountCents: number;
  status: string;
  attempts: number;
  errorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const aFila = (r: FilaReembolso): ReembolsoAdminFila => ({
  id: r.id,
  pedidoId: r.orderId,
  tipo: r.type as TipoReembolso,
  subpedidoId: r.subOrderId,
  montoCents: r.amountCents,
  estado: r.status as EstadoReembolso,
  intentos: r.attempts,
  codigoError: r.errorCode,
  creadoEn: r.createdAt,
  actualizadoEn: r.updatedAt,
});

/**
 * Llama a las funciones SQL de pago (research R3) y lee las tablas propias de `payments` (`payments`,
 * `refunds`, `webhook_events`). Nunca lee tablas de otros módulos: lo que necesita de `orders` lo trae una función.
 */
@Injectable()
export class DrizzlePagosRepository implements PagosRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  private async llamar<T>(consulta: ReturnType<typeof sql>): Promise<T> {
    try {
      const filas = await this.db.execute<{ r: unknown }>(consulta);
      return comoObjeto<T>(filas[0]?.r);
    } catch (error) {
      throw traducirErrorPago(error) ?? error;
    }
  }

  async prepararPago(
    pedidoId: string,
    clienteId: string,
    ctx: ContextoPeticion,
  ): Promise<ResultadoPreparar> {
    const r = await this.llamar<{
      resultado: 'OK' | 'EXPIRADO' | 'NO_PAGABLE';
      estado_pago: EstadoPago;
      pedido_id?: string;
      total_cents?: number;
      shipping_cents?: number;
      expira_en?: string;
      preferencia?: { id: string; init_point: string; sandbox_init_point: string } | null;
      subpedidos?: { id: string; codigo: string; subtotal_cents: number; productos: number }[];
    }>(
      sql`select preparar_pago(${pedidoId}::uuid, ${clienteId}::uuid, ${contextoJson(ctx)}::jsonb) as r`,
    );
    if (r.resultado !== 'OK') return { resultado: r.resultado, estadoPago: r.estado_pago };
    return {
      resultado: 'OK',
      estadoPago: r.estado_pago,
      pedidoId: r.pedido_id!,
      totalCents: Number(r.total_cents),
      shippingCents: Number(r.shipping_cents),
      expiraEn: new Date(r.expira_en!),
      preferencia: r.preferencia
        ? {
            id: r.preferencia.id,
            initPoint: r.preferencia.init_point,
            sandboxInitPoint: r.preferencia.sandbox_init_point,
          }
        : null,
      subpedidos: (r.subpedidos ?? []).map((s) => ({
        id: s.id,
        codigo: s.codigo,
        subtotalCents: Number(s.subtotal_cents),
        productos: Number(s.productos),
      })),
    };
  }

  async registrarPreferencia(
    pedidoId: string,
    preferencia: { id: string; initPoint: string; sandboxInitPoint: string },
    ctx: ContextoPeticion,
  ): Promise<PreferenciaGuardada> {
    const r = await this.llamar<{
      id: string;
      init_point: string;
      sandbox_init_point: string;
      reutilizada: boolean;
    }>(sql`select registrar_preferencia(${pedidoId}::uuid, ${preferencia.id}, ${preferencia.initPoint},
                                        ${preferencia.sandboxInitPoint}, ${contextoJson(ctx)}::jsonb) as r`);
    return {
      id: r.id,
      initPoint: r.init_point,
      sandboxInitPoint: r.sandbox_init_point,
      reutilizada: r.reutilizada,
    };
  }

  async obtenerPagoPedido(
    pedidoId: string,
    clienteId: string,
    expirar = true,
  ): Promise<PagoDelPedido> {
    const r = await this.llamar<{
      pedido_id: string;
      estado_pago: EstadoPago;
      total_cents: number;
      shipping_cents: number;
      expira_en: string | null;
      reembolsos: {
        id: string;
        tipo: TipoReembolso;
        subpedido_id: string | null;
        monto_cents: number;
        estado: EstadoReembolso;
        creado_en: string;
      }[];
    }>(
      sql`select obtener_pago_pedido(${pedidoId}::uuid, ${clienteId}::uuid, ${expirar}::boolean) as r`,
    );
    return {
      pedidoId: r.pedido_id,
      estadoPago: r.estado_pago,
      totalCents: Number(r.total_cents),
      shippingCents: Number(r.shipping_cents),
      expiraEn: r.expira_en ? new Date(r.expira_en) : null,
      reembolsos: r.reembolsos.map((x) => ({
        id: x.id,
        tipo: x.tipo,
        subpedidoId: x.subpedido_id,
        montoCents: Number(x.monto_cents),
        estado: x.estado,
        creadoEn: new Date(x.creado_en),
      })),
    };
  }

  async cancelarNoPagado(
    pedidoId: string,
    clienteId: string,
    ctx: ContextoPeticion,
  ): Promise<{ resultado: 'OK' | 'NO_PAGABLE'; estadoPago: EstadoPago }> {
    const r = await this.llamar<{ resultado: 'OK' | 'NO_PAGABLE'; estado_pago: EstadoPago }>(
      sql`select cancelar_pedido_no_pagado(${pedidoId}::uuid, ${clienteId}::uuid, ${contextoJson(ctx)}::jsonb) as r`,
    );
    return { resultado: r.resultado, estadoPago: r.estado_pago };
  }

  async registrarEventoWebhook(
    requestId: string,
    mpPaymentId: string | null,
    tema: string,
  ): Promise<{ nuevo: boolean; procesado: boolean }> {
    return this.llamar(
      sql`select registrar_evento_webhook(${requestId}, ${mpPaymentId}, ${tema}) as r`,
    );
  }

  async marcarEventoProcesado(requestId: string, resultado: string): Promise<void> {
    await this.db.execute(sql`select marcar_evento_procesado(${requestId}, ${resultado})`);
  }

  async registrarPago(
    datos: DatosRegistrarPago,
    ctx: ContextoPeticion,
  ): Promise<ResultadoRegistrarPago> {
    const r = await this.llamar<{
      resultado: ResultadoRegistrarPago['resultado'];
      estado_pago?: EstadoPago;
      cambio: boolean;
      reembolso_id?: string;
    }>(sql`select registrar_pago(${datos.pedidoId}::uuid, ${datos.mpPaymentId}, ${datos.status},
                                 ${datos.statusDetail}, ${datos.montoCents}::bigint, ${datos.moneda},
                                 ${datos.aprobadoEn ? datos.aprobadoEn.toISOString() : null}::timestamptz,
                                 ${contextoJson(ctx)}::jsonb) as r`);
    return {
      resultado: r.resultado,
      estadoPago: r.estado_pago ?? null,
      cambio: r.cambio,
      reembolsoId: r.reembolso_id ?? null,
    };
  }

  async obtenerReembolso(id: string): Promise<ReembolsoParaEjecutar | null> {
    if (!UUID.test(id)) return null;
    const filas = await this.db
      .select({
        id: refunds.id,
        mpPaymentId: payments.mpPaymentId,
        montoCents: refunds.amountCents,
        clave: refunds.idempotencyKey,
        estado: refunds.status,
      })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .where(eq(refunds.id, id));
    const f = filas[0];
    if (!f) return null;
    return {
      id: f.id,
      mpPaymentId: f.mpPaymentId,
      montoCents: f.montoCents,
      claveIdempotencia: f.clave,
      estado: f.estado as EstadoReembolso,
    };
  }

  async completarReembolso(
    id: string,
    mpRefundId: string,
    ctx: ContextoPeticion,
  ): Promise<EstadoPago> {
    const r = await this.llamar<{ estado_pago: EstadoPago }>(
      sql`select completar_reembolso(${id}::uuid, ${mpRefundId}, ${contextoJson(ctx)}::jsonb) as r`,
    );
    return r.estado_pago;
  }

  async fallarReembolso(id: string, codigoError: string, ctx: ContextoPeticion): Promise<void> {
    try {
      await this.db.execute(
        sql`select fallar_reembolso(${id}::uuid, ${codigoError}, ${contextoJson(ctx)}::jsonb)`,
      );
    } catch (error) {
      throw traducirErrorPago(error) ?? error;
    }
  }

  async reintentarReembolso(id: string, adminId: string, ctx: ContextoPeticion): Promise<void> {
    if (!UUID.test(id)) {
      await this.llamar(
        sql`select reintentar_reembolso(${'00000000-0000-0000-0000-000000000000'}::uuid, ${adminId}::uuid, '{}'::jsonb) as r`,
      );
      return;
    }
    await this.llamar(
      sql`select reintentar_reembolso(${id}::uuid, ${adminId}::uuid, ${contextoJson(ctx)}::jsonb) as r`,
    );
  }

  async listarReembolsos(estados: EstadoReembolso[]): Promise<ReembolsoAdminFila[]> {
    const filas = await this.db
      .select()
      .from(refunds)
      .where(inArray(refunds.status, estados))
      .orderBy(desc(refunds.createdAt), desc(refunds.id))
      .limit(200);
    return filas.map(aFila);
  }

  async buscarReembolsoAdmin(id: string): Promise<ReembolsoAdminFila | null> {
    if (!UUID.test(id)) return null;
    const filas = await this.db
      .select()
      .from(refunds)
      .where(and(eq(refunds.id, id)));
    return filas[0] ? aFila(filas[0]) : null;
  }

  async totalesDelPeriodo(
    desde: Date,
    hasta: Date,
  ): Promise<{ cobradoCents: number; reembolsadoCents: number }> {
    const [cobrado] = await this.db
      .select({ total: sql<string>`coalesce(sum(${payments.amountCents}), 0)::text` })
      .from(payments)
      .where(
        and(
          eq(payments.outcome, 'APLICADO'),
          sql`coalesce(${payments.approvedAt}, ${payments.createdAt}) >= ${desde.toISOString()}::timestamptz
              and coalesce(${payments.approvedAt}, ${payments.createdAt}) < ${hasta.toISOString()}::timestamptz`,
        ),
      );
    const [reembolsado] = await this.db
      .select({ total: sql<string>`coalesce(sum(${refunds.amountCents}), 0)::text` })
      .from(refunds)
      .where(
        and(
          eq(refunds.status, 'COMPLETADO'),
          sql`${refunds.completedAt} >= ${desde.toISOString()}::timestamptz
              and ${refunds.completedAt} < ${hasta.toISOString()}::timestamptz`,
        ),
      );
    return {
      cobradoCents: Number(cobrado?.total ?? 0),
      reembolsadoCents: Number(reembolsado?.total ?? 0),
    };
  }
}

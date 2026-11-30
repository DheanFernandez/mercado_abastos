import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type { DashboardRepository, DatosDashboard } from '../application/dashboard.js';

const num = (v: unknown): number => Number(v ?? 0);

/**
 * Consultas de SOLO LECTURA (SELECT) para el tablero del admin. Cruza tablas de varios módulos a propósito
 * (es un informe); no escribe nada. Todas usan el rango [desde, hasta) y el día de Lima.
 */
@Injectable()
export class DrizzleDashboardRepository implements DashboardRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async consultar(desde: Date, hasta: Date): Promise<DatosDashboard> {
    const d = desde.toISOString();
    const h = hasta.toISOString();

    const [ventas, estados, productos, puestos, repartidores] = await Promise.all([
      // Total cobrado: pagos aplicados, por día de Lima.
      this.db.execute<{ dia: string; total: string; pedidos: string }>(sql`
        SELECT to_char((coalesce(approved_at, created_at) AT TIME ZONE 'America/Lima')::date, 'YYYY-MM-DD') AS dia,
               sum(amount_cents)::text AS total, count(*)::text AS pedidos
          FROM payments
         WHERE outcome = 'APLICADO'
           AND coalesce(approved_at, created_at) >= ${d}::timestamptz
           AND coalesce(approved_at, created_at) < ${h}::timestamptz
         GROUP BY 1`),
      // Estado del pedido: entregado, en reparto (pagado y con repartidor) o su estado de pago.
      this.db.execute<{ estado: string; cantidad: string }>(sql`
        SELECT CASE
                 WHEN delivered_at IS NOT NULL THEN 'ENTREGADO'
                 WHEN courier_id IS NOT NULL AND payment_status IN ('PAGADO', 'REEMBOLSADO_PARCIAL') THEN 'EN_REPARTO'
                 ELSE payment_status
               END AS estado,
               count(*)::text AS cantidad
          FROM orders
         WHERE created_at >= ${d}::timestamptz AND created_at < ${h}::timestamptz
         GROUP BY 1
         ORDER BY 2 DESC`),
      // Más vendidos por monto (cantidad mezcla kilos y unidades), solo pedidos pagados y subpedidos vigentes.
      this.db.execute<{ product_id: string; nombre: string; cantidad: string; monto: string }>(sql`
        SELECT oi.product_id, max(oi.product_name) AS nombre,
               sum(oi.quantity)::text AS cantidad, sum(oi.subtotal_cents)::text AS monto
          FROM order_items oi
          JOIN sub_orders so ON so.id = oi.sub_order_id
          JOIN orders o ON o.id = so.order_id
         WHERE o.paid_at >= ${d}::timestamptz AND o.paid_at < ${h}::timestamptz
           AND so.status NOT IN ('CANCELADO', 'RECHAZADO')
         GROUP BY oi.product_id
         ORDER BY sum(oi.subtotal_cents) DESC, max(oi.product_name)
         LIMIT 5`),
      this.db.execute<{ stall_id: string; codigo: string; nombre: string; monto: string }>(sql`
        SELECT stall_id, max(stall_code) AS codigo, max(stall_name) AS nombre, sum(amount_cents)::text AS monto
          FROM settlements
         WHERE created_at >= ${d}::timestamptz AND created_at < ${h}::timestamptz
         GROUP BY stall_id
         ORDER BY sum(amount_cents) DESC, max(stall_code)
         LIMIT 5`),
      // Ganancia del repartidor = envío de cada pedido entregado (domain/entrega.ts de orders).
      this.db.execute<{ entregados: string; ganancia: string }>(sql`
        SELECT count(*)::text AS entregados, coalesce(sum(shipping_cents), 0)::text AS ganancia
          FROM orders
         WHERE delivered_at >= ${d}::timestamptz AND delivered_at < ${h}::timestamptz`),
    ]);

    return {
      ventasPorDia: ventas.map((f) => ({ dia: f.dia, totalCents: num(f.total) })),
      pedidosPagados: ventas.reduce((suma, f) => suma + num(f.pedidos), 0),
      pedidosPorEstado: estados.map((f) => ({ estado: f.estado, cantidad: num(f.cantidad) })),
      topProductos: productos.map((f) => ({
        productId: f.product_id,
        nombre: f.nombre,
        cantidadVendida: num(f.cantidad),
        montoCents: num(f.monto),
      })),
      topPuestos: puestos.map((f) => ({
        stallId: f.stall_id,
        codigo: f.codigo,
        nombre: f.nombre,
        liquidadoCents: num(f.monto),
      })),
      entregados: num(repartidores[0]?.entregados),
      gananciaRepartidoresCents: num(repartidores[0]?.ganancia),
    };
  }
}

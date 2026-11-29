import type { EstadoPago } from '../orders/enums.js';

/** Máximo de pedidos que "Mis pedidos" verifica solos al cargar (cuida el límite de verificaciones por usuario). */
export const MAX_AUTO_VERIFICACIONES = 3;

/**
 * Auto-recuperación del pago (fix 008): pedidos que conviene verificar con Mercado Pago al cargar la pantalla porque
 * el aviso (webhook) pudo no llegar. Solo los pendientes o rechazados que no se verificaron ya en esta sesión,
 * hasta `MAX_AUTO_VERIFICACIONES` (los más recientes, primero de la lista).
 */
export function pedidosAAutoVerificar(
  pedidos: ReadonlyArray<{ id: string; paymentStatus: EstadoPago }>,
  yaVerificados: ReadonlySet<string>,
  max: number = MAX_AUTO_VERIFICACIONES,
): string[] {
  return pedidos
    .filter(
      (p) =>
        (p.paymentStatus === 'PENDIENTE_PAGO' || p.paymentStatus === 'RECHAZADO_PAGO') &&
        !yaVerificados.has(p.id),
    )
    .slice(0, max)
    .map((p) => p.id);
}

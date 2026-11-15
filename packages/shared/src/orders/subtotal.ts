/**
 * Subtotal de una línea en céntimos (research R6): precio × cantidad redondeado al céntimo (la mitad
 * sube) y nunca menos de 1 céntimo. Todo en enteros: el precio en céntimos y la cantidad en milésimas.
 * El mismo cálculo lo hace `crear_pedido` en SQL (`greatest(1, round(...))`).
 */
export function calcularSubtotalCentimos(
  precioCentimos: number,
  cantidadMilesimas: number,
): number {
  return Math.max(1, Math.floor((precioCentimos * cantidadMilesimas + 500) / 1000));
}

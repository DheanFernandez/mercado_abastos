// Dinero de la spec 008. Todo el sistema trabaja en céntimos enteros (PEN); el proveedor usa decimales de 2 cifras.

/** Céntimos → decimal de 2 cifras para Mercado Pago (3500 → 35). */
export function centimosAMonto(centimos: number): number {
  return Math.round(centimos) / 100;
}

/** Decimal del proveedor → céntimos enteros (35.1 → 3510), sin errores de coma flotante. */
export function montoACentimos(monto: number): number {
  return Math.round(monto * 100);
}

/** Comisión de plataforma sobre un subtotal en céntimos. `pct` de 0 a 100 con hasta 2 decimales. */
export function calcularComision(subtotalCentimos: number, pct: number): number {
  const centesimas = Math.round(pct * 100);
  return Math.round((subtotalCentimos * centesimas) / 10_000);
}

/** `monto_liquidacion` de un subpedido = subtotal − comisión. */
export function calcularLiquidacion(subtotalCentimos: number, pct: number): number {
  return subtotalCentimos - calcularComision(subtotalCentimos, pct);
}

/** Total del pedido = Σ subtotales + envío. */
export function calcularTotal(subtotalesCentimos: number[], envioCentimos: number): number {
  return subtotalesCentimos.reduce((suma, s) => suma + s, 0) + envioCentimos;
}

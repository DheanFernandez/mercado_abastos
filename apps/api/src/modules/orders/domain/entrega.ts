import { LONGITUD_PIN, type EstadoSubpedido } from '@mercado/shared';

// Reglas de la entrega con repartidor (spec 009). Sin dependencias de framework. Las funciones SQL
// `tomar_pedido`, `recoger_subpedido` y `entregar_pedido` aplican las mismas reglas de forma atómica; esto las
// replica para armar las respuestas (qué botón mostrar) y para probarlas sin base de datos.

/** Subpedido que sigue en juego: ni CANCELADO ni RECHAZADO. */
export const esVivo = (estado: EstadoSubpedido): boolean =>
  estado !== 'CANCELADO' && estado !== 'RECHAZADO';

/** Subpedido que aún falta entregar al cliente (vivo y no ENTREGADO): cuenta para el límite del repartidor. */
export const estaPorEntregar = (estado: EstadoSubpedido): boolean =>
  estado === 'PENDIENTE' || estado === 'ACEPTADO' || estado === 'LISTO' || estado === 'RECOGIDO';

/** Pedido activo del repartidor: tiene algún subpedido por entregar. */
export const esPedidoActivo = (estados: readonly EstadoSubpedido[]): boolean =>
  estados.some(estaPorEntregar);

/** Un pedido se puede ofrecer a repartidores si aún tiene algún subpedido sin recoger. */
export const esTomable = (estados: readonly EstadoSubpedido[]): boolean =>
  estados.some((e) => e === 'PENDIENTE' || e === 'ACEPTADO' || e === 'LISTO');

/** Solo un subpedido LISTO se puede recoger. */
export const puedeRecoger = (estado: EstadoSubpedido): boolean => estado === 'LISTO';

/** "Entregar" exige al menos un RECOGIDO y que todos los vivos ya lo estén o estén entregados. */
export function puedeEntregar(estados: readonly EstadoSubpedido[]): boolean {
  const porEntregar = estados.filter(estaPorEntregar);
  return porEntregar.length > 0 && porEntregar.every((e) => e === 'RECOGIDO');
}

const FORMATO_PIN = new RegExp(`^[0-9]{${LONGITUD_PIN}}$`);
export const esFormatoPin = (pin: string): boolean => FORMATO_PIN.test(pin);

/** Intentos que quedan antes del bloqueo (nunca negativo). */
export const intentosRestantes = (intentos: number, maximo: number): number =>
  Math.max(0, maximo - intentos);

/** Ganancia del repartidor: el envío de cada pedido entregado. */
export const gananciaRepartidor = (pedidos: readonly { enviocentimos: number }[]): number =>
  pedidos.reduce((suma, p) => suma + p.enviocentimos, 0);

/** Texto "Recogido · pagado S/ 12.50" que ve el comerciante. */
export function etiquetaRecogido(montoCentimos: number): string {
  return `Recogido · pagado S/ ${(montoCentimos / 100).toFixed(2)}`;
}

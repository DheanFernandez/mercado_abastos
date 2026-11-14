// Textos que llegan de la petición (ruta, id pedido) y se guardan en audit_log (spec 002, aclaración
// FR-026). Los controla quien hace la petición: sin límite harían crecer audit_log y su índice, y uno
// demasiado largo o con \u0000 haría fallar el INSERT y dejaría el intento sin registrar.

/** Longitud máxima de `ruta` en los detalles de ACCESO_DENEGADO (y de `entidadId` cuando es la ruta). */
export const MAX_RUTA_AUDITADA = 256;

/** Longitud máxima de `idPedido` en los detalles de ACCESO_DENEGADO por puesto ajeno. */
export const MAX_ID_PEDIDO = 64;

/**
 * Cambia los caracteres de control por "?" (PostgreSQL no admite \u0000 en `text` ni en `jsonb`) y
 * recorta a `max` puntos de código, para no partir nunca un par sustituto (`jsonb` lo rechazaría).
 */
export function textoAuditable(texto: string, max: number): string {
  // oxlint-disable-next-line no-control-regex -- se buscan justamente los caracteres de control.
  return Array.from(texto.replace(/[\u0000-\u001f\u007f]/g, '?'))
    .slice(0, max)
    .join('');
}

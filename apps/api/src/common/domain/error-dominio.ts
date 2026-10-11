import type { CodigoError } from '@mercado/shared';

/**
 * Error de una regla de negocio. No depende de NestJS, así que el `domain/` de cualquier módulo puede
 * lanzarlo. El filtro global lo convierte en la respuesta `{ statusCode, code, message, details? }`
 * con el estado HTTP que corresponde a su código (`ESTADO_HTTP_POR_CODIGO`).
 */
export class ErrorDominio extends Error {
  constructor(
    readonly codigo: CodigoError,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ErrorDominio';
  }
}

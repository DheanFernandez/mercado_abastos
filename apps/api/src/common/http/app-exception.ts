import { ESTADO_HTTP_POR_CODIGO, type CodigoError } from '@mercado/shared';
import { ErrorDominio } from '../domain/error-dominio.js';

export interface OpcionesAppException {
  details?: Record<string, unknown>;
  /** Cabeceras de la respuesta, p. ej. `Retry-After` en un 429. */
  headers?: Record<string, string>;
}

/** Error de la capa de aplicación o presentación con un `CodigoError` del contrato (ADR-004). */
export class AppException extends ErrorDominio {
  readonly headers: Record<string, string>;

  constructor(codigo: CodigoError, message: string, opciones: OpcionesAppException = {}) {
    super(codigo, message, opciones.details);
    this.name = 'AppException';
    this.headers = opciones.headers ?? {};
  }

  get statusCode(): number {
    return ESTADO_HTTP_POR_CODIGO[this.codigo];
  }
}

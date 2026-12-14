import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { ESTADO_HTTP_POR_CODIGO, type CodigoError, type ErrorResponse } from '@mercado/shared';
import type { Request, Response } from 'express';
import { ErrorDominio } from '../domain/error-dominio.js';
import { MENSAJE_ACCESO_DENEGADO } from '../domain/mensajes.js';
import { redactSecrets } from '../redact.js';
import { AppException } from './app-exception.js';
import { cabecerasEnviadas, enviarJson, ponerCabecera } from './respuesta-http.js';

export const PREFIJO_API = '/api/v1';

const MENSAJE_INTERNO = 'Ocurrió un error inesperado. Inténtalo de nuevo.';

const POR_ESTADO: Record<number, { code: CodigoError; message: string }> = {
  400: { code: 'VALIDACION', message: 'Revisa los datos ingresados.' },
  401: { code: 'NO_AUTENTICADO', message: 'Inicia sesión para continuar.' },
  403: { code: 'ACCESO_DENEGADO', message: MENSAJE_ACCESO_DENEGADO },
  404: { code: 'NO_ENCONTRADO', message: 'No se encontró el recurso solicitado.' },
  413: { code: 'VALIDACION', message: 'Los datos enviados son demasiado grandes.' },
  429: { code: 'DEMASIADAS_PETICIONES', message: 'Demasiadas peticiones. Inténtalo más tarde.' },
};

/** Errores de los middlewares de Express (p. ej. body-parser con un JSON mal formado). */
function estadoDeErrorHttp(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { status, type } = error as { status?: unknown; type?: unknown };
  return typeof status === 'number' && typeof type === 'string' && status >= 400 && status < 500
    ? status
    : undefined;
}

/**
 * Filtro global (ADR-004). En `/api/v1` toda respuesta de error tiene la forma
 * `{ statusCode, code, message, details? }` y un error inesperado nunca expone detalles técnicos
 * (FR-041). Fuera de `/api/v1` (`/health`, `/health/ready`) se conserva la respuesta de la excepción.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();
    if (cabecerasEnviadas(res)) return;

    const url = req.originalUrl ?? req.url ?? '';
    if (exception instanceof HttpException && !url.startsWith(PREFIJO_API)) {
      const cuerpo = exception.getResponse();
      enviarJson(
        res,
        exception.getStatus(),
        typeof cuerpo === 'string'
          ? { statusCode: exception.getStatus(), message: cuerpo }
          : cuerpo,
      );
      return;
    }

    const body = this.cuerpo(exception);
    if (exception instanceof AppException) {
      for (const [nombre, valor] of Object.entries(exception.headers))
        ponerCabecera(res, nombre, valor);
    }
    enviarJson(res, body.statusCode, body);
  }

  private cuerpo(exception: unknown): ErrorResponse {
    if (exception instanceof ErrorDominio) {
      return {
        statusCode: ESTADO_HTTP_POR_CODIGO[exception.codigo],
        code: exception.codigo,
        message: exception.message,
        ...(exception.details ? { details: exception.details } : {}),
      };
    }
    const estado =
      exception instanceof HttpException ? exception.getStatus() : estadoDeErrorHttp(exception);
    if (estado !== undefined && estado < 500) {
      const conocido = POR_ESTADO[estado] ?? POR_ESTADO[400];
      return { statusCode: estado, ...conocido };
    }
    this.logger.error(redactSecrets(describir(exception)));
    return { statusCode: 500, code: 'ERROR_INTERNO', message: MENSAJE_INTERNO };
  }
}

function describir(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.stack ?? `${error.name}: ${error.message}`;
}

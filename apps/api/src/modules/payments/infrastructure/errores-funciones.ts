import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import {
  MENSAJE_ACCESO_DENEGADO,
  MENSAJE_PEDIDO_NO_ENCONTRADO,
} from '../../../common/domain/mensajes.js';

// Traduce las excepciones de las funciones SQL de pago (research R3) a `ErrorDominio`. Las funciones lanzan
// `RAISE EXCEPTION '<CODIGO>' USING ERRCODE = 'P0001', DETAIL = '<json>'`. Nunca se filtra el texto de PostgreSQL.

interface ErrorPostgres {
  code?: unknown;
  message?: unknown;
  detail?: unknown;
  cause?: unknown;
}

/** Drizzle envuelve el error de postgres.js en `cause`; se busca el que lleva el código SQLSTATE. */
function errorOriginal(error: unknown): ErrorPostgres | null {
  let actual: unknown = error;
  for (let i = 0; i < 4 && typeof actual === 'object' && actual !== null; i++) {
    const e = actual as ErrorPostgres;
    if (typeof e.code === 'string') return e;
    actual = e.cause;
  }
  return null;
}

function detalle(texto: unknown): Record<string, unknown> | null {
  if (typeof texto !== 'string' || texto === '') return {};
  try {
    const valor: unknown = JSON.parse(texto);
    return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
      ? (valor as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** `ErrorDominio` de una excepción de las funciones de pago, o `null` si el error no es de ellas. */
export function traducirErrorPago(error: unknown): ErrorDominio | null {
  const origen = errorOriginal(error);
  if (!origen || origen.code !== 'P0001' || typeof origen.message !== 'string') return null;
  const datos = detalle(origen.detail);
  if (datos === null) return new ErrorDominio('ERROR_INTERNO', 'Ocurrió un error inesperado.');

  switch (origen.message) {
    case 'NO_ENCONTRADO':
      return new ErrorDominio('NO_ENCONTRADO', MENSAJE_PEDIDO_NO_ENCONTRADO);
    case 'ACCESO_DENEGADO':
      return new ErrorDominio('ACCESO_DENEGADO', MENSAJE_ACCESO_DENEGADO);
    case 'TRANSICION_INVALIDA':
      return new ErrorDominio(
        'TRANSICION_INVALIDA',
        'Esa acción no es posible desde el estado actual.',
        datos,
      );
    case 'OPERACION_NO_PERMITIDA':
      return new ErrorDominio(
        'OPERACION_NO_PERMITIDA',
        datos.regla === 'REEMBOLSO_EXCEDE_PAGO'
          ? 'El reembolso excede el monto pagado.'
          : 'La operación no está permitida.',
        datos,
      );
    default:
      return new ErrorDominio('ERROR_INTERNO', 'Ocurrió un error inesperado.');
  }
}

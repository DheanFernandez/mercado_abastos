import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { MENSAJE_ACCESO_DENEGADO } from '../../../common/domain/mensajes.js';
import { MENSAJE_NO_ENCONTRADO } from '../domain/mensajes.js';

// Traduce las excepciones de `crear_pedido` y `cambiar_estado_subpedido` (research R3, R4 y R12). Las
// funciones lanzan `RAISE EXCEPTION '<CODIGO>' USING ERRCODE = 'P0001', DETAIL = '<json>'`; aquí se
// convierten en `ErrorDominio` con su `details`. Nunca se filtra el texto de PostgreSQL.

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

/**
 * Devuelve el `ErrorDominio` que corresponde a una excepción de las funciones, o `null` si el error no es
 * de ellas (el llamador lo relanza tal cual y el filtro global responde 500 sin detalles).
 */
export function traducirErrorFuncion(error: unknown): ErrorDominio | null {
  const origen = errorOriginal(error);
  if (!origen || origen.code !== 'P0001' || typeof origen.message !== 'string') return null;
  const datos = detalle(origen.detail);
  if (datos === null) return new ErrorDominio('ERROR_INTERNO', 'Ocurrió un error inesperado.');

  switch (origen.message) {
    case 'STOCK_INSUFICIENTE':
      return new ErrorDominio(
        'STOCK_INSUFICIENTE',
        'Algunos productos no tienen stock suficiente.',
        { productos: datos.productos ?? [] },
      );
    case 'OPERACION_NO_PERMITIDA':
      return new ErrorDominio(
        'OPERACION_NO_PERMITIDA',
        datos.regla === 'CLAVE_IDEMPOTENCIA_REUTILIZADA'
          ? 'Esa clave de confirmación ya se usó con otro contenido.'
          : datos.regla === 'PEDIDO_SIN_PAGAR'
            ? 'El pedido aún no está pagado: cancela el pedido completo.'
            : 'Algunos productos ya no están disponibles.',
        datos,
      );
    case 'VALIDACION':
      return new ErrorDominio('VALIDACION', 'Revisa los datos ingresados.', {
        campos: datos.campos ?? [],
      });
    case 'TRANSICION_INVALIDA':
      return new ErrorDominio(
        'TRANSICION_INVALIDA',
        'Esa acción no es posible desde el estado actual.',
        datos,
      );
    case 'NO_ENCONTRADO':
      return new ErrorDominio('NO_ENCONTRADO', MENSAJE_NO_ENCONTRADO);
    case 'ACCESO_DENEGADO':
      return new ErrorDominio('ACCESO_DENEGADO', MENSAJE_ACCESO_DENEGADO);
    default:
      return new ErrorDominio('ERROR_INTERNO', 'Ocurrió un error inesperado.');
  }
}

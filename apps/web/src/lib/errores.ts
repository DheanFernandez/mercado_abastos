import type { CampoInvalido, CodigoError, ErrorResponse } from '@mercado/shared';

/** Error de una llamada a la API: `codigo` es el de la API, o `RED` si no hubo respuesta. */
export class ApiError extends Error {
  constructor(
    readonly estado: number,
    readonly codigo: CodigoError | 'RED' | 'TIEMPO' | 'DESCONOCIDO',
    mensaje: string,
    readonly campos: CampoInvalido[] = [],
    readonly reintentarEnSegundos?: number,
    /** `details` de la respuesta (p. ej. `productos` en un 409 de pedidos). */
    readonly detalles: Record<string, unknown> = {},
  ) {
    super(mensaje);
    this.name = 'ApiError';
  }
}

/** Códigos cuyo mensaje del servidor ya es claro y específico (nombra el motivo). */
const USAR_MENSAJE_DEL_SERVIDOR = new Set<string>([
  'EMAIL_EN_USO',
  'EMAIL_NO_EDITABLE',
  'OPERACION_NO_PERMITIDA',
  'TRANSICION_INVALIDA',
  // Spec 009 (repartidor): el servidor ya nombra el motivo.
  'PEDIDO_YA_ASIGNADO',
  'LIMITE_ENTREGAS_ACTIVAS',
  'ENTREGA_NO_LISTA',
  'PIN_INCORRECTO',
  'ENTREGA_BLOQUEADA',
  // Sector, categoría y producto comparten el código: el servidor dice cuál es (spec 003).
  'NOMBRE_EN_USO',
]);

const GENERICO = 'Ocurrió un error inesperado. Inténtalo de nuevo.';

const MENSAJES: Record<string, string> = {
  VALIDACION: 'Revisa los datos marcados e inténtalo de nuevo.',
  CREDENCIALES_INVALIDAS: 'El email o la contraseña no son correctos.',
  CUENTA_SUSPENDIDA: 'Tu cuenta está suspendida. Contacta con el administrador del mercado.',
  DEMASIADAS_PETICIONES: 'Hiciste demasiados intentos. Espera unos minutos e inténtalo otra vez.',
  EMAIL_EN_USO: 'Ese email ya está registrado.',
  TOKEN_INVALIDO: 'El enlace ya no es válido: venció o ya se usó. Pide uno nuevo.',
  NO_AUTENTICADO: 'Inicia sesión para continuar.',
  SESION_INVALIDA: 'Tu sesión terminó. Inicia sesión de nuevo.',
  REFRESH_ROTADO: 'Tu sesión se está renovando. Inténtalo de nuevo.',
  ORIGEN_NO_PERMITIDO: 'Esta página no está autorizada para esa operación.',
  ACCESO_DENEGADO: 'No tienes permiso para hacer esto.',
  NO_ENCONTRADO: 'No encontramos lo que buscas.',
  // Spec 002
  NOMBRE_EN_USO: 'Ya existe un sector con ese nombre.',
  STOCK_INSUFICIENTE: 'No hay stock suficiente de algunos productos. Revisa tu carrito.',
  CODIGO_EN_USO: 'Ya existe un puesto con ese código.',
  NUMERO_EN_USO: 'Ese número ya lo tiene otro puesto del mismo sector.',
  CONTRASENA_ACTUAL_INCORRECTA: 'La contraseña actual no es correcta.',
  SERVICIO_NO_DISPONIBLE: 'El servicio no está disponible por ahora. Inténtalo en unos minutos.',
  ERROR_INTERNO: GENERICO,
  TIEMPO: 'La petición tardó demasiado en responder. Inténtalo de nuevo.',
  RED: 'No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.',
};

function enMinutos(segundos: number): string {
  const m = Math.ceil(segundos / 60);
  return m <= 1 ? 'un minuto' : `${m} minutos`;
}

/** El error es un 403 por permiso (rol, o puesto ajeno o inexistente: RB-01). */
export function esAccesoDenegado(error: unknown): boolean {
  return error instanceof ApiError && error.codigo === 'ACCESO_DENEGADO';
}

/** Mensaje en español para mostrar al usuario a partir de cualquier error. */
export function mensajeDeError(error: unknown): string {
  if (!(error instanceof ApiError)) return GENERICO;
  const espera = error.reintentarEnSegundos
    ? `Espera ${enMinutos(error.reintentarEnSegundos)} e inténtalo otra vez.`
    : 'Espera unos minutos e inténtalo otra vez.';
  if (error.codigo === 'CUENTA_BLOQUEADA_TEMPORALMENTE') {
    return `Demasiados intentos fallidos. ${espera}`;
  }
  if (error.codigo === 'DEMASIADAS_PETICIONES') return `Hiciste demasiados intentos. ${espera}`;
  if (USAR_MENSAJE_DEL_SERVIDOR.has(error.codigo) && error.message) return error.message;
  return MENSAJES[error.codigo] ?? GENERICO;
}

/** Errores por campo de un `VALIDACION` (FR-041), indexados por nombre de campo. */
export function camposDeError(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {};
  return Object.fromEntries(error.campos.map((c) => [c.campo, c.mensaje]));
}

export function aApiError(estado: number, cuerpo: unknown, retryAfter: string | null): ApiError {
  const e = (cuerpo ?? {}) as Partial<ErrorResponse>;
  const campos = Array.isArray(e.details?.campos) ? (e.details.campos as CampoInvalido[]) : [];
  const espera = Number(retryAfter);
  return new ApiError(
    estado,
    (e.code ?? 'DESCONOCIDO') as ApiError['codigo'],
    typeof e.message === 'string' ? e.message : '',
    campos,
    Number.isFinite(espera) && espera > 0 ? espera : undefined,
    e.details && typeof e.details === 'object' ? e.details : {},
  );
}

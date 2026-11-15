/**
 * Mensaje único de "acceso denegado" (403). Lo usan el guard de roles (spec 001, FR-030) y la
 * comprobación de propiedad de puestos (spec 002, RB-01): así un 403 por rol y uno por puesto ajeno o
 * inexistente son indistinguibles por su contenido.
 */
export const MENSAJE_ACCESO_DENEGADO = 'No tienes permiso para realizar esta acción.';

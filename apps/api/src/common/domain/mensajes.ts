/**
 * Mensaje único de "acceso denegado" (403). Lo usan el guard de roles (spec 001, FR-030) y la
 * comprobación de propiedad de puestos (spec 002, RB-01): así un 403 por rol y uno por puesto ajeno o
 * inexistente son indistinguibles por su contenido.
 */
export const MENSAJE_ACCESO_DENEGADO = 'No tienes permiso para realizar esta acción.';

/**
 * Mensaje único de "pedido no encontrado" (RB-01): idéntico al de `orders/domain/mensajes.ts`, para que un pedido
 * ajeno, inexistente o con id no UUID sea indistinguible también en los endpoints de pago (spec 008).
 */
export const MENSAJE_PEDIDO_NO_ENCONTRADO = 'El pedido no existe o no está disponible.';

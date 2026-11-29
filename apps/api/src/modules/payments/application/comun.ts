import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { MENSAJE_PEDIDO_NO_ENCONTRADO } from '../../../common/domain/mensajes.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const esUuid = (id: string): boolean => UUID.test(id);

/** Mismo error para un pedido ajeno, inexistente o con id no UUID (RB-01). */
export const pedidoNoEncontrado = () =>
  new ErrorDominio('NO_ENCONTRADO', MENSAJE_PEDIDO_NO_ENCONTRADO);

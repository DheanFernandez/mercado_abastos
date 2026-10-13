import type { Rol } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { esRolGestionable } from './rol.js';

/**
 * Cambio de rol por el admin (FR-024): solo entre COMERCIANTE, REPARTIDOR y ADMIN, nunca desde ni
 * hacia CLIENTE y nunca el propio. Las specs posteriores pueden añadir condiciones previas.
 *
 * Asignar el rol que ya tiene no es un cambio: `cambia` es `false` y no se cierra ninguna sesión.
 */
export function validarCambioRol(datos: {
  actorId: string;
  usuarioId: string;
  rolActual: Rol;
  rolNuevo: Rol;
}): { cambia: boolean } {
  if (datos.actorId === datos.usuarioId) {
    throw new ErrorDominio('OPERACION_NO_PERMITIDA', 'No puedes cambiar tu propio rol.');
  }
  if (!esRolGestionable(datos.rolActual)) {
    throw new ErrorDominio('OPERACION_NO_PERMITIDA', 'El rol de un cliente no se puede cambiar.');
  }
  if (!esRolGestionable(datos.rolNuevo)) {
    throw new ErrorDominio(
      'OPERACION_NO_PERMITIDA',
      'Solo se puede asignar el rol COMERCIANTE, REPARTIDOR o ADMIN.',
    );
  }
  return { cambia: datos.rolActual !== datos.rolNuevo };
}

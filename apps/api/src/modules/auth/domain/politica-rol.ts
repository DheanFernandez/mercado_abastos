import { Rol } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { exigeOtroAdminActivo } from './politica-suspension.js';
import { esRolGestionable } from './rol.js';
import type { Usuario } from './usuario.js';

/**
 * Quitar el rol ADMIN a un admin ACTIVA reduce los admins activos, así que exige que quede otro
 * (FR-024, igual que la suspensión en FR-026; research R11b). Degradar a un admin pendiente o
 * suspendido no los reduce.
 */
export function quitaAdminActivo(usuario: Pick<Usuario, 'rol' | 'estado'>, rolNuevo: Rol): boolean {
  return exigeOtroAdminActivo(usuario) && rolNuevo !== Rol.ADMIN;
}

/**
 * Cambio de rol por el admin (FR-024): solo entre COMERCIANTE, REPARTIDOR y ADMIN, nunca desde ni
 * hacia CLIENTE y nunca el propio. Las specs posteriores pueden añadir condiciones previas.
 *
 * Asignar el rol que ya tiene no es un cambio: `cambia` es `false` y no se cierra ninguna sesión.
 * `otrosAdminsActivos` es nulo (o no se pasa) si no hizo falta contarlos (`quitaAdminActivo`).
 */
export function validarCambioRol(datos: {
  actorId: string;
  usuarioId: string;
  rolActual: Rol;
  rolNuevo: Rol;
  otrosAdminsActivos?: number | null;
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
  if (datos.otrosAdminsActivos === 0) {
    throw new ErrorDominio(
      'OPERACION_NO_PERMITIDA',
      'No se puede quitar el rol de admin al último admin activo del sistema.',
    );
  }
  return { cambia: datos.rolActual !== datos.rolNuevo };
}

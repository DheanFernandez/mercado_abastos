import { EstadoCuenta, Rol } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import type { Usuario } from './usuario.js';

const MENSAJE_MOTIVO = 'El motivo debe tener entre 5 y 500 caracteres.';

/**
 * Motivo obligatorio de una suspensión o reactivación (FR-026): 5 a 500 caracteres, contados como
 * puntos de código y sin los espacios de los extremos. El esquema de la API ya lo valida; esta es la
 * segunda barrera (y el CHECK de `account_status_log`, la tercera).
 */
export function validarMotivo(motivo: string): string {
  const limpio = motivo.trim();
  const longitud = [...limpio].length;
  if (longitud < 5 || longitud > 500) {
    throw new ErrorDominio('VALIDACION', MENSAJE_MOTIVO, {
      campos: [{ campo: 'reason', mensaje: MENSAJE_MOTIVO }],
    });
  }
  return limpio;
}

/** Suspender a un admin activo exige que quede al menos otro admin activo (FR-026). */
export function exigeOtroAdminActivo(usuario: Pick<Usuario, 'rol' | 'estado'>): boolean {
  return usuario.rol === Rol.ADMIN && usuario.estado === EstadoCuenta.ACTIVA;
}

/**
 * Reglas de FR-026 además de la máquina de estados: nadie se suspende a sí mismo y el sistema nunca
 * se queda sin admins activos. `otrosAdminsActivos` es nulo si no hizo falta contarlos.
 */
export function validarSuspension(datos: {
  actorId: string;
  usuarioId: string;
  otrosAdminsActivos: number | null;
}): void {
  if (datos.actorId === datos.usuarioId) {
    throw new ErrorDominio('OPERACION_NO_PERMITIDA', 'No puedes suspender tu propia cuenta.');
  }
  if (datos.otrosAdminsActivos === 0) {
    throw new ErrorDominio(
      'OPERACION_NO_PERMITIDA',
      'No se puede suspender al último admin activo del sistema.',
    );
  }
}

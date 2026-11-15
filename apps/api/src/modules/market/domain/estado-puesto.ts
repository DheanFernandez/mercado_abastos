import type { EstadoPuesto } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';

// Máquina de estados del puesto (FR-006, FR-007, research R8). Función pura: no toca la BD.

export interface DatosTransicion {
  actual: EstadoPuesto;
  nuevo: EstadoPuesto;
  tieneComerciante: boolean;
  /** Motivo indicado por el admin; uno vacío o de solo espacios cuenta como ausente. */
  motivo: string | null | undefined;
}

export interface EfectosTransicion {
  /** FR-007: pasar a INACTIVO o SUSPENDIDO cierra la tienda en la misma transacción. */
  cerrarTienda: boolean;
}

/** Entrar en SUSPENDIDO o salir de él exige motivo (FR-006). */
function exigeMotivo(actual: EstadoPuesto, nuevo: EstadoPuesto): boolean {
  return actual === 'SUSPENDIDO' || nuevo === 'SUSPENDIDO';
}

/**
 * Valida la transición y devuelve sus efectos. Lanza `TRANSICION_INVALIDA` si el estado no cambia o
 * falta el motivo, y `OPERACION_NO_PERMITIDA` (`PUESTO_SIN_COMERCIANTE`) si se activa un puesto sin
 * comerciante. Una transición no permitida nunca se aplica en silencio (principio VIII).
 */
export function validarTransicion(datos: DatosTransicion): EfectosTransicion {
  const { actual, nuevo } = datos;
  if (actual === nuevo) {
    throw new ErrorDominio('TRANSICION_INVALIDA', `El puesto ya está ${nuevo}.`);
  }
  if (exigeMotivo(actual, nuevo) && !datos.motivo?.trim()) {
    throw new ErrorDominio(
      'TRANSICION_INVALIDA',
      'Indica un motivo para suspender un puesto o para levantar su suspensión.',
    );
  }
  if (nuevo === 'ACTIVO' && !datos.tieneComerciante) {
    throw new ErrorDominio(
      'OPERACION_NO_PERMITIDA',
      'Un puesto sin comerciante no puede estar activo. Asocia primero un comerciante.',
      { regla: 'PUESTO_SIN_COMERCIANTE' },
    );
  }
  return { cerrarTienda: nuevo !== 'ACTIVO' };
}

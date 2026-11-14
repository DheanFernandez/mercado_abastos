import type { EstadoCuenta, EstadoPuesto, Rol } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';

// Política de asociación puesto–comerciante (FR-011 a FR-015, research R5). Función pura: decide qué
// operación es una petición `PUT /stalls/{id}/merchant` y sus efectos, sin tocar la BD.

export interface DatosAsignacion {
  puesto: { comercianteId: string | null; estado: EstadoPuesto };
  /** Usuario a asociar (ya bloqueado por el llamador), o null para quitar el comerciante. */
  usuario: { id: string; rol: Rol; estado: EstadoCuenta } | null;
  motivo: string | null | undefined;
}

export type TipoAsignacion = 'ASOCIAR' | 'REASIGNAR' | 'QUITAR';

export interface DecisionAsignacion {
  tipo: TipoAsignacion;
  /** FR-014: reasignar y quitar cierran la tienda en la misma transacción. */
  cerrarTienda: boolean;
  /** FR-014: quitar el comerciante de un puesto ACTIVO lo pasa a INACTIVO. */
  pasarAInactivo: boolean;
}

const regla = (nombre: string, mensaje: string) =>
  new ErrorDominio('OPERACION_NO_PERMITIDA', mensaje, { regla: nombre });

/**
 * - Sin usuario → QUITAR (exige motivo y que el puesto tenga comerciante).
 * - Usuario sobre un puesto sin comerciante → ASOCIAR (motivo opcional).
 * - Usuario sobre un puesto con otro comerciante → REASIGNAR solo si hay motivo; sin motivo es una
 *   asociación que llegó tarde (FR-015) y se rechaza con PUESTO_CON_COMERCIANTE.
 * El usuario debe ser COMERCIANTE y no estar suspendido (FR-012); el rol se comprueba primero.
 */
export function decidirAsignacion(datos: DatosAsignacion): DecisionAsignacion {
  const motivo = datos.motivo?.trim() ? datos.motivo.trim() : null;
  const { puesto, usuario } = datos;

  if (usuario === null) {
    if (puesto.comercianteId === null) {
      throw regla('PUESTO_SIN_COMERCIANTE', 'El puesto no tiene comerciante que quitar.');
    }
    if (motivo === null) {
      throw new ErrorDominio('VALIDACION', 'Revisa los datos ingresados.', {
        campos: [{ campo: 'reason', mensaje: 'Indica el motivo para quitar al comerciante.' }],
      });
    }
    return { tipo: 'QUITAR', cerrarTienda: true, pasarAInactivo: puesto.estado === 'ACTIVO' };
  }

  if (usuario.rol !== 'COMERCIANTE') {
    throw regla('USUARIO_NO_COMERCIANTE', 'El usuario no tiene el rol de comerciante.');
  }
  if (usuario.estado === 'SUSPENDIDA') {
    throw regla(
      'COMERCIANTE_SUSPENDIDO',
      'La cuenta del comerciante está suspendida. Reactívala antes de asociarla.',
    );
  }
  if (puesto.comercianteId === usuario.id) {
    throw regla('MISMO_COMERCIANTE', 'Ese comerciante ya está asociado al puesto.');
  }
  if (puesto.comercianteId === null) {
    return { tipo: 'ASOCIAR', cerrarTienda: false, pasarAInactivo: false };
  }
  if (motivo === null) {
    throw regla(
      'PUESTO_CON_COMERCIANTE',
      'El puesto ya tiene comerciante. Para reasignarlo, indica un motivo.',
    );
  }
  return { tipo: 'REASIGNAR', cerrarTienda: true, pasarAInactivo: false };
}

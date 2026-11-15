import { ErrorDominio } from '../../../common/domain/error-dominio.js';

/** Lo único que catalog necesita saber de un puesto propio ya comprobado por `AccesoPuestos`. */
export interface PuestoConEstado {
  estado: string;
}

/**
 * FR-010: solo se escribe sobre productos de puestos ACTIVOS. La cuenta del comerciante ya está
 * garantizada activa por el guard de sesión (research R2). Consultar no exige esta comprobación.
 */
export function exigirPuestoActivo(puesto: PuestoConEstado): void {
  if (puesto.estado !== 'ACTIVO') {
    throw new ErrorDominio(
      'OPERACION_NO_PERMITIDA',
      'El puesto no está activo: puedes consultar sus productos, pero no modificarlos todavía.',
      { regla: 'PUESTO_NO_ACTIVO' },
    );
  }
}

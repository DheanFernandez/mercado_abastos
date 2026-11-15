import { EstadoCuenta } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import type { Usuario } from './usuario.js';

/** Campos que el admin puede corregir, con los nombres del contrato (FR-025a). */
export type CampoCorregible = 'name' | 'phone' | 'email';

export interface Cambio {
  antes: string;
  despues: string;
}

export interface Correccion {
  /** Solo los campos cuyo valor cambia; es lo que se audita en USUARIO_CORREGIDO. */
  cambios: Partial<Record<CampoCorregible, Cambio>>;
  /** Si cambia el email hay que emitir un enlace nuevo al email corregido. */
  cambiaEmail: boolean;
}

const COLUMNA: Record<CampoCorregible, 'nombre' | 'telefono' | 'email'> = {
  name: 'nombre',
  phone: 'telefono',
  email: 'email',
};

/**
 * Corrección de datos por el admin (FR-025a). Nombre y teléfono se corrigen en cualquier estado; el
 * email solo mientras la cuenta está pendiente de activación. Los valores llegan ya validados y
 * normalizados (FR-005); uno igual al actual no cuenta como cambio.
 */
export function calcularCorreccion(
  actual: Pick<Usuario, 'nombre' | 'telefono' | 'email' | 'estado'>,
  datos: Partial<Record<CampoCorregible, string>>,
): Correccion {
  const cambios: Partial<Record<CampoCorregible, Cambio>> = {};
  for (const campo of ['name', 'phone', 'email'] as const) {
    const despues = datos[campo];
    const antes = actual[COLUMNA[campo]];
    if (despues !== undefined && despues !== antes) cambios[campo] = { antes, despues };
  }
  if (cambios.email && actual.estado !== EstadoCuenta.PENDIENTE_ACTIVACION) {
    throw new ErrorDominio(
      'EMAIL_NO_EDITABLE',
      'El email solo se puede corregir mientras la cuenta está pendiente de activación.',
    );
  }
  return { cambios, cambiaEmail: cambios.email !== undefined };
}

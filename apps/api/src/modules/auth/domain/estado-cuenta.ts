import { EstadoCuenta } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';

// Máquina de estados de la cuenta (data-model.md, principio VIII). Toda transición no listada se
// rechaza con TRANSICION_INVALIDA; nunca se aplica en silencio.
//
//   alta por admin ──▶ PENDIENTE_ACTIVACION ──activar──▶ ACTIVA ◀── registro / semilla
//                         │                                │
//                         └──suspender──▶ SUSPENDIDA ◀──suspender
//                                           │ reactivar: ACTIVA si tiene contraseña,
//                                           │            PENDIENTE_ACTIVACION si no

/** Cómo nace una cuenta. */
export type OrigenCuenta = 'REGISTRO' | 'ALTA' | 'SEMILLA';

export type EventoCuenta = 'ACTIVAR' | 'SUSPENDER' | 'REACTIVAR';

export function estadoInicial(origen: OrigenCuenta): EstadoCuenta {
  return origen === 'ALTA' ? EstadoCuenta.PENDIENTE_ACTIVACION : EstadoCuenta.ACTIVA;
}

const VERBOS: Record<EventoCuenta, string> = {
  ACTIVAR: 'activar',
  SUSPENDER: 'suspender',
  REACTIVAR: 'reactivar',
};

const DESCRIPCION: Record<EstadoCuenta, string> = {
  PENDIENTE_ACTIVACION: 'pendiente de activación',
  ACTIVA: 'activa',
  SUSPENDIDA: 'suspendida',
};

export function transicionar(
  actual: EstadoCuenta,
  evento: EventoCuenta,
  { tieneContrasena }: { tieneContrasena: boolean },
): EstadoCuenta {
  switch (`${actual}:${evento}`) {
    case 'PENDIENTE_ACTIVACION:ACTIVAR':
      return EstadoCuenta.ACTIVA;
    case 'PENDIENTE_ACTIVACION:SUSPENDER':
    case 'ACTIVA:SUSPENDER':
      return EstadoCuenta.SUSPENDIDA;
    case 'SUSPENDIDA:REACTIVAR':
      return tieneContrasena ? EstadoCuenta.ACTIVA : EstadoCuenta.PENDIENTE_ACTIVACION;
    default:
      throw new ErrorDominio(
        'TRANSICION_INVALIDA',
        `No se puede ${VERBOS[evento]} una cuenta ${DESCRIPCION[actual]}.`,
      );
  }
}

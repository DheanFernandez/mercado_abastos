import type { EstadoCuenta, EstadoPuesto, Horario, MotivoCerrada } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { mismoHorario } from './horario.js';

// Reglas de la tienda virtual (FR-021, FR-022, research R6). Funciones puras.

export interface SituacionTienda {
  /** La tienda está marcada como abierta por el comerciante. */
  marcadaAbierta: boolean;
  estadoPuesto: EstadoPuesto;
  tieneComerciante: boolean;
  /** Estado de la cuenta del comerciante (spec 001); null si el puesto no tiene comerciante. */
  estadoCuenta: EstadoCuenta | null;
}

/**
 * Por qué la tienda no cuenta como abierta, o null si cuenta como abierta. Prevalecen los motivos del
 * puesto, después los de la cuenta del comerciante y, por último, que esté marcada como cerrada.
 */
export function motivoCerrada(s: SituacionTienda): MotivoCerrada | null {
  if (s.estadoPuesto === 'SUSPENDIDO') return 'PUESTO_SUSPENDIDO';
  if (!s.tieneComerciante) return 'SIN_COMERCIANTE';
  if (s.estadoPuesto === 'INACTIVO') return 'PUESTO_INACTIVO';
  if (s.estadoCuenta === 'SUSPENDIDA') return 'COMERCIANTE_SUSPENDIDO';
  if (s.estadoCuenta !== 'ACTIVA') return 'COMERCIANTE_PENDIENTE';
  if (!s.marcadaAbierta) return 'MARCADA_CERRADA';
  return null;
}

/** FR-022: marcada como abierta, puesto ACTIVO y cuenta del comerciante ACTIVA. */
export function abiertaEfectiva(s: SituacionTienda): boolean {
  return motivoCerrada(s) === null;
}

/** Escrituras del comerciante sobre su tienda (FR-021). */
export type OperacionTienda = 'EDITAR' | 'ABRIR' | 'CERRAR';

/**
 * FR-021 según el estado del puesto:
 * - ACTIVO: editar, abrir y cerrar.
 * - INACTIVO: editar y cerrar (la tienda ya está cerrada: no cambia nada); abrir → PUESTO_NO_ACTIVO.
 * - SUSPENDIDO: solo lectura; cualquier escritura → PUESTO_SUSPENDIDO.
 */
export function verificarEscrituraTienda(estado: EstadoPuesto, operacion: OperacionTienda): void {
  if (estado === 'SUSPENDIDO') {
    throw new ErrorDominio(
      'OPERACION_NO_PERMITIDA',
      'El puesto está suspendido: su tienda es de solo lectura. Contacta a la administración.',
      { regla: 'PUESTO_SUSPENDIDO' },
    );
  }
  if (estado === 'INACTIVO' && operacion === 'ABRIR') {
    throw new ErrorDominio(
      'OPERACION_NO_PERMITIDA',
      'El puesto no está activo: puedes preparar la tienda, pero no abrirla todavía.',
      { regla: 'PUESTO_NO_ACTIVO' },
    );
  }
}

/** Lo que la interfaz puede ofrecer al comerciante (`canEditStore`, `canOpenStore`). */
export function capacidadesTienda(estado: EstadoPuesto): {
  puedeEditar: boolean;
  puedeAbrir: boolean;
} {
  return { puedeEditar: estado !== 'SUSPENDIDO', puedeAbrir: estado === 'ACTIVO' };
}

export interface ContenidoTienda {
  nombre: string;
  descripcion: string | null;
  horario: Horario;
}

/** Campos que cambian, con antes y después, para TIENDA_EDITADA (FR-029, research R10). */
export function diferenciaTienda(
  antes: ContenidoTienda,
  despues: ContenidoTienda,
): Record<string, { antes: unknown; despues: unknown }> {
  const cambios: Record<string, { antes: unknown; despues: unknown }> = {};
  if (antes.nombre !== despues.nombre)
    cambios.name = { antes: antes.nombre, despues: despues.nombre };
  if (antes.descripcion !== despues.descripcion) {
    cambios.description = { antes: antes.descripcion, despues: despues.descripcion };
  }
  if (!mismoHorario(antes.horario, despues.horario)) {
    cambios.hours = { antes: antes.horario, despues: despues.horario };
  }
  return cambios;
}

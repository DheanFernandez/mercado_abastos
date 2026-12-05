import type { DiaSemana, EstadoCuenta, EstadoPuesto, MotivoCerrada, Rol } from '@mercado/shared';

export const ROTULO_ROL: Record<Rol, string> = {
  CLIENTE: 'Cliente',
  COMERCIANTE: 'Comerciante',
  REPARTIDOR: 'Repartidor',
  ADMIN: 'Administrador',
};

export const ROTULO_ESTADO: Record<EstadoCuenta, string> = {
  PENDIENTE_ACTIVACION: 'Pendiente de activación',
  ACTIVA: 'Activa',
  SUSPENDIDA: 'Suspendida',
};

export const ROTULO_ESTADO_PUESTO: Record<EstadoPuesto, string> = {
  ACTIVO: 'Activo',
  INACTIVO: 'Inactivo',
  SUSPENDIDO: 'Suspendido',
};

/** Por qué la tienda no está abierta para los clientes (FR-022). */
export const ROTULO_MOTIVO_CERRADA: Record<MotivoCerrada, string> = {
  MARCADA_CERRADA: 'Cerrada por el comerciante',
  PUESTO_INACTIVO: 'El puesto está inactivo',
  PUESTO_SUSPENDIDO: 'El puesto está suspendido',
  SIN_COMERCIANTE: 'El puesto no tiene comerciante',
  COMERCIANTE_SUSPENDIDO: 'La cuenta del comerciante está suspendida',
  COMERCIANTE_PENDIENTE: 'El comerciante aún no activó su cuenta',
};

export const ROTULO_DIA: Record<DiaSemana, string> = {
  LUNES: 'Lunes',
  MARTES: 'Martes',
  MIERCOLES: 'Miércoles',
  JUEVES: 'Jueves',
  VIERNES: 'Viernes',
  SABADO: 'Sábado',
  DOMINGO: 'Domingo',
};

/** Fecha y hora en hora de Lima (America/Lima), p. ej. "08/11/2026, 14:30". */
export function fechaLima(iso: string): string {
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

// Formato de moneda y fecha compartido con la API (spec 011): una sola implementación en @mercado/shared.
export { formatearFecha, formatearMoneda } from '@mercado/shared';

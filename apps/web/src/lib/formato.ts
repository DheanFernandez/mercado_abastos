import type { EstadoCuenta, Rol } from '@mercado/shared';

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

/** Fecha y hora en hora de Lima (America/Lima), p. ej. "08/11/2026, 14:30". */
export function fechaLima(iso: string): string {
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

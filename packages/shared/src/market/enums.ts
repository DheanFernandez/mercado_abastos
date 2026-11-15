// Enums de la spec 002 (data-model.md). Cada uno es un objeto constante y un tipo con el mismo nombre,
// como en auth/enums.ts.

export const EstadoPuesto = {
  ACTIVO: 'ACTIVO',
  INACTIVO: 'INACTIVO',
  SUSPENDIDO: 'SUSPENDIDO',
} as const;
export type EstadoPuesto = (typeof EstadoPuesto)[keyof typeof EstadoPuesto];
export const ESTADOS_PUESTO = Object.values(EstadoPuesto) as [EstadoPuesto, ...EstadoPuesto[]];

/** Días del horario de la tienda, en el orden en que se guardan (research R9). */
export const DiaSemana = {
  LUNES: 'LUNES',
  MARTES: 'MARTES',
  MIERCOLES: 'MIERCOLES',
  JUEVES: 'JUEVES',
  VIERNES: 'VIERNES',
  SABADO: 'SABADO',
  DOMINGO: 'DOMINGO',
} as const;
export type DiaSemana = (typeof DiaSemana)[keyof typeof DiaSemana];
export const DIAS_SEMANA = Object.values(DiaSemana) as [DiaSemana, ...DiaSemana[]];

/** Por qué una tienda no cuenta como abierta (FR-022, data-model "Valores derivados"). */
export const MotivoCerrada = {
  MARCADA_CERRADA: 'MARCADA_CERRADA',
  PUESTO_INACTIVO: 'PUESTO_INACTIVO',
  PUESTO_SUSPENDIDO: 'PUESTO_SUSPENDIDO',
  SIN_COMERCIANTE: 'SIN_COMERCIANTE',
  COMERCIANTE_SUSPENDIDO: 'COMERCIANTE_SUSPENDIDO',
  COMERCIANTE_PENDIENTE: 'COMERCIANTE_PENDIENTE',
} as const;
export type MotivoCerrada = (typeof MotivoCerrada)[keyof typeof MotivoCerrada];
export const MOTIVOS_CERRADA = Object.values(MotivoCerrada) as [MotivoCerrada, ...MotivoCerrada[]];

/** Valores de `details.regla` en un error `OPERACION_NO_PERMITIDA` de la 002 (research R7). */
export const ReglaMercado = {
  PUESTO_SIN_COMERCIANTE: 'PUESTO_SIN_COMERCIANTE',
  PUESTO_CON_COMERCIANTE: 'PUESTO_CON_COMERCIANTE',
  MISMO_COMERCIANTE: 'MISMO_COMERCIANTE',
  USUARIO_NO_COMERCIANTE: 'USUARIO_NO_COMERCIANTE',
  COMERCIANTE_SUSPENDIDO: 'COMERCIANTE_SUSPENDIDO',
  SECTOR_CON_PUESTOS: 'SECTOR_CON_PUESTOS',
  PUESTO_NO_ACTIVO: 'PUESTO_NO_ACTIVO',
  PUESTO_SUSPENDIDO: 'PUESTO_SUSPENDIDO',
  COMERCIANTE_CON_PUESTOS: 'COMERCIANTE_CON_PUESTOS',
} as const;
export type ReglaMercado = (typeof ReglaMercado)[keyof typeof ReglaMercado];
export const REGLAS_MERCADO = Object.values(ReglaMercado) as [ReglaMercado, ...ReglaMercado[]];

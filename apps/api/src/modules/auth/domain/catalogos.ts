// Valores propios del módulo auth que no forman parte del contrato público (data-model.md).

/** Para qué sirve un enlace de un solo uso. */
export const PropositoToken = {
  ACTIVACION: 'ACTIVACION',
  RECUPERACION: 'RECUPERACION',
} as const;
export type PropositoToken = (typeof PropositoToken)[keyof typeof PropositoToken];
export const PROPOSITOS_TOKEN = Object.values(PropositoToken) as [
  PropositoToken,
  ...PropositoToken[],
];

/** Por qué se cerró una sesión (FR-013, FR-016, research R2). */
export const MotivoRevocacion = {
  LOGOUT: 'LOGOUT',
  REUSO_REFRESH: 'REUSO_REFRESH',
  RESTABLECIMIENTO: 'RESTABLECIMIENTO',
  CAMBIO_CONTRASENA: 'CAMBIO_CONTRASENA',
  CAMBIO_ROL: 'CAMBIO_ROL',
  SUSPENSION: 'SUSPENSION',
} as const;
export type MotivoRevocacion = (typeof MotivoRevocacion)[keyof typeof MotivoRevocacion];
export const MOTIVOS_REVOCACION = Object.values(MotivoRevocacion) as [
  MotivoRevocacion,
  ...MotivoRevocacion[],
];

/** Acciones del historial de estado de una cuenta (FR-026). */
export const AccionEstado = {
  SUSPENDER: 'SUSPENDER',
  REACTIVAR: 'REACTIVAR',
} as const;
export type AccionEstado = (typeof AccionEstado)[keyof typeof AccionEstado];
export const ACCIONES_ESTADO = Object.values(AccionEstado) as [AccionEstado, ...AccionEstado[]];

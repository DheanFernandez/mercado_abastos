// Enums de la spec 001 (data-model.md). Cada uno es un objeto constante y un tipo con el mismo nombre,
// para usarlos como valor (`Rol.ADMIN`) y como tipo (`Rol`).

export const Rol = {
  CLIENTE: 'CLIENTE',
  COMERCIANTE: 'COMERCIANTE',
  REPARTIDOR: 'REPARTIDOR',
  ADMIN: 'ADMIN',
} as const;
export type Rol = (typeof Rol)[keyof typeof Rol];
export const ROLES = Object.values(Rol) as [Rol, ...Rol[]];

/** Roles que el admin puede asignar al crear un usuario o cambiar su rol (FR-022, FR-024). */
export const RolGestionable = {
  COMERCIANTE: 'COMERCIANTE',
  REPARTIDOR: 'REPARTIDOR',
  ADMIN: 'ADMIN',
} as const;
export type RolGestionable = (typeof RolGestionable)[keyof typeof RolGestionable];
export const ROLES_GESTIONABLES = Object.values(RolGestionable) as [
  RolGestionable,
  ...RolGestionable[],
];

export const EstadoCuenta = {
  PENDIENTE_ACTIVACION: 'PENDIENTE_ACTIVACION',
  ACTIVA: 'ACTIVA',
  SUSPENDIDA: 'SUSPENDIDA',
} as const;
export type EstadoCuenta = (typeof EstadoCuenta)[keyof typeof EstadoCuenta];
export const ESTADOS_CUENTA = Object.values(EstadoCuenta) as [EstadoCuenta, ...EstadoCuenta[]];

export const CreadoVia = {
  AUTORREGISTRO: 'AUTORREGISTRO',
  ADMIN: 'ADMIN',
  SEED: 'SEED',
} as const;
export type CreadoVia = (typeof CreadoVia)[keyof typeof CreadoVia];
export const CREADO_VIA = Object.values(CreadoVia) as [CreadoVia, ...CreadoVia[]];

import { ROLES, ROLES_GESTIONABLES, type Rol, type RolGestionable } from '@mercado/shared';

export { Rol, ROLES } from '@mercado/shared';

/** Todos los roles: para las acciones de cualquier usuario autenticado (FR-031). */
export const TODOS_LOS_ROLES: readonly Rol[] = ROLES;

/** COMERCIANTE, REPARTIDOR o ADMIN: los que el admin puede asignar (FR-022, FR-024). */
export function esRolGestionable(rol: Rol): rol is RolGestionable {
  return (ROLES_GESTIONABLES as readonly Rol[]).includes(rol);
}

import { SetMetadata } from '@nestjs/common';
import type { Rol } from '@mercado/shared';

export const ROLES_PERMITIDOS = 'auth:roles';

/**
 * Roles que pueden ejecutar la ruta (FR-030). En el método o en el controlador; el del método
 * prevalece. Para "cualquier usuario autenticado": `@Roles(...TODOS_LOS_ROLES)`.
 */
export const Roles = (...roles: Rol[]) => SetMetadata(ROLES_PERMITIDOS, roles);

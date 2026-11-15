import type { Rol } from '@mercado/shared';

/** Usuario que ejecuta un caso de uso (el `UsuarioAutenticado` de la petición encaja). */
export interface Actor {
  id: string;
  rol: Rol;
}

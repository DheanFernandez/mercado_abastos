import type { EstadoCuenta, Rol } from '@mercado/shared';
import type { DbTx } from '../../../../database/transaction.js';
import type { NuevoUsuario, Usuario } from '../../domain/usuario.js';

export interface FiltroListadoUsuarios {
  /** Se busca en nombre o email sin distinguir mayúsculas. */
  texto?: string;
  rol?: Rol;
  estado?: EstadoCuenta;
  desplazamiento: number;
  limite: number;
}

export interface UsuariosRepository {
  /** Ordenado por fecha de alta, del más reciente al más antiguo (FR-025). */
  listar(filtro: FiltroListadoUsuarios): Promise<{ items: Usuario[]; total: number }>;
  buscarPorId(id: string, tx?: DbTx): Promise<Usuario | null>;
  /** `email` ya normalizado. */
  buscarPorEmail(email: string, tx?: DbTx): Promise<Usuario | null>;
  /** Lanza `EMAIL_EN_USO` si el email ya existe (UNIQUE de la BD, FR-003). */
  insertar(usuario: NuevoUsuario, tx?: DbTx): Promise<Usuario>;
}

export const USUARIOS_REPOSITORY = Symbol('USUARIOS_REPOSITORY');

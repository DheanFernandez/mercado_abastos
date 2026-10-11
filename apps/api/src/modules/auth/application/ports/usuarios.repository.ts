import type { DbTx } from '../../../../database/transaction.js';
import type { NuevoUsuario, Usuario } from '../../domain/usuario.js';

export interface UsuariosRepository {
  buscarPorId(id: string, tx?: DbTx): Promise<Usuario | null>;
  /** `email` ya normalizado. */
  buscarPorEmail(email: string, tx?: DbTx): Promise<Usuario | null>;
  /** Lanza `EMAIL_EN_USO` si el email ya existe (UNIQUE de la BD, FR-003). */
  insertar(usuario: NuevoUsuario, tx?: DbTx): Promise<Usuario>;
}

export const USUARIOS_REPOSITORY = Symbol('USUARIOS_REPOSITORY');

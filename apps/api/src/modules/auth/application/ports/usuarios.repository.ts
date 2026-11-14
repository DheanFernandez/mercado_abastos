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
  /** Id, nombre, email y estado de los usuarios con esos ids (los que no existen se omiten). */
  buscarResumenes(
    ids: readonly string[],
  ): Promise<{ id: string; nombre: string; email: string; estado: EstadoCuenta }[]>;
  /** `email` ya normalizado. */
  buscarPorEmail(email: string, tx?: DbTx): Promise<Usuario | null>;
  /**
   * Bloquea la fila (`SELECT ... FOR UPDATE`) hasta el fin de la transacción, para que dos cambios
   * del admin sobre la misma cuenta no se pisen.
   */
  buscarPorIdParaActualizar(id: string, tx: DbTx): Promise<Usuario | null>;
  /** Lanza `EMAIL_EN_USO` si el email ya existe (UNIQUE de la BD, FR-003). */
  insertar(usuario: NuevoUsuario, tx?: DbTx): Promise<Usuario>;
  /** `INSERT ... ON CONFLICT (email) DO NOTHING`: `null` si el email ya existía (FR-023). */
  insertarSiNoExiste(usuario: NuevoUsuario, tx: DbTx): Promise<Usuario | null>;
  /**
   * PENDIENTE_ACTIVACION → ACTIVA con la contraseña (FR-021). Condicional sobre el estado: `null` si
   * la cuenta ya no estaba pendiente.
   */
  activar(id: string, passwordHash: string, ahora: Date, tx: DbTx): Promise<Usuario | null>;
  /**
   * Nueva contraseña por un enlace de recuperación (FR-019). Condicional: solo si la cuenta sigue
   * ACTIVA; si no, `null`.
   */
  restablecerContrasena(
    id: string,
    passwordHash: string,
    ahora: Date,
    tx: DbTx,
  ): Promise<Usuario | null>;
  /** Corrige nombre, teléfono o email (FR-025a). Lanza `EMAIL_EN_USO` si el email ya existe. */
  corregir(
    id: string,
    campos: Partial<Pick<Usuario, 'nombre' | 'telefono' | 'email'>>,
    tx: DbTx,
  ): Promise<Usuario>;
  cambiarRol(id: string, rol: Rol, tx: DbTx): Promise<Usuario>;
  /** Suspensión y reactivación (FR-026); la transición ya la validó el dominio. */
  cambiarEstado(id: string, estado: EstadoCuenta, tx: DbTx): Promise<Usuario>;
  /**
   * Bloqueo transaccional común a todas las suspensiones y cambios de rol (research R11b): los
   * serializa para que dos admins no se suspendan ni se degraden mutuamente a la vez. Se toma antes
   * de bloquear la fila del usuario.
   */
  bloquearGestionDeEstados(tx: DbTx): Promise<void>;
  /** Admins ACTIVA distintos de `excluirId` (FR-024, FR-026: nunca quedarse sin admins activos). */
  contarAdminsActivos(excluirId: string, tx: DbTx): Promise<number>;
}

export const USUARIOS_REPOSITORY = Symbol('USUARIOS_REPOSITORY');

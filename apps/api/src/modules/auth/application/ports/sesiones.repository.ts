import type { EstadoCuenta, Rol } from '@mercado/shared';
import type { DbTx } from '../../../../database/transaction.js';
import type { MotivoRevocacion } from '../../domain/catalogos.js';
import type { Sesion } from '../../domain/sesion.js';

export interface SesionConUsuario {
  sesion: Sesion;
  usuario: { id: string; rol: Rol; estado: EstadoCuenta };
}

export interface DatosNuevaSesion {
  sesion: Sesion;
  /** Refresh token en claro; el repositorio guarda solo su SHA-256 (FR-020). */
  refreshToken: string;
  ip: string | null;
  userAgent: string | null;
}

/** Refresh token encontrado por su hash, con su sesión y el usuario de la sesión. */
export interface RefreshEncontrado extends SesionConUsuario {
  tokenId: string;
  /** Nulo si es el token vigente de la sesión; si no, cuándo se rotó (research R2). */
  rotadoEn: Date | null;
}

export interface SesionesRepository {
  crear(datos: DatosNuevaSesion, tx?: DbTx): Promise<void>;
  /** Busca por el refresh token en claro (el repositorio compara su SHA-256). */
  buscarPorRefresh(refreshToken: string): Promise<RefreshEncontrado | null>;
  /**
   * Rotación atómica: marca el token como rotado solo si seguía vigente
   * (`UPDATE ... WHERE rotated_at IS NULL`) y guarda el nuevo. `false` si otro refresh se adelantó.
   */
  rotarRefresh(
    tokenId: string,
    sesionId: string,
    nuevoRefreshToken: string,
    ahora: Date,
    tx: DbTx,
  ): Promise<boolean>;
  /** Actividad del refresh: siempre actualiza `last_activity_at` (FR-015). */
  registrarActividad(sesionId: string, ahora: Date, tx: DbTx): Promise<void>;
  buscarConUsuario(sesionId: string): Promise<SesionConUsuario | null>;
  /** Actualiza `last_activity_at` solo si pasó al menos un minuto desde la última vez (R2). */
  tocarActividad(sesionId: string, ahora: Date): Promise<void>;
  /** `true` si la sesión estaba abierta y se cerró ahora. */
  revocar(sesionId: string, motivo: MotivoRevocacion, ahora: Date, tx?: DbTx): Promise<boolean>;
  /**
   * Cierra todas las sesiones abiertas del usuario y devuelve sus ids (FR-016). Con `exceptoSesionId`
   * deja abierta esa sesión (cambio de contraseña, FR-029).
   */
  revocarTodas(
    usuarioId: string,
    motivo: MotivoRevocacion,
    ahora: Date,
    tx?: DbTx,
    exceptoSesionId?: string,
  ): Promise<string[]>;
}

export const SESIONES_REPOSITORY = Symbol('SESIONES_REPOSITORY');

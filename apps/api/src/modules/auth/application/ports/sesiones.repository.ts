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

export interface SesionesRepository {
  crear(datos: DatosNuevaSesion, tx?: DbTx): Promise<void>;
  buscarConUsuario(sesionId: string): Promise<SesionConUsuario | null>;
  /** Actualiza `last_activity_at` solo si pasó al menos un minuto desde la última vez (R2). */
  tocarActividad(sesionId: string, ahora: Date): Promise<void>;
  /** `true` si la sesión estaba abierta y se cerró ahora. */
  revocar(sesionId: string, motivo: MotivoRevocacion, ahora: Date, tx?: DbTx): Promise<boolean>;
  /** Cierra todas las sesiones abiertas del usuario y devuelve sus ids (FR-016). */
  revocarTodas(
    usuarioId: string,
    motivo: MotivoRevocacion,
    ahora: Date,
    tx?: DbTx,
  ): Promise<string[]>;
}

export const SESIONES_REPOSITORY = Symbol('SESIONES_REPOSITORY');

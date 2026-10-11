export interface EstadoBloqueo {
  bloqueado: boolean;
  /** Segundos hasta poder reintentar (cabecera `Retry-After`); 0 si no está bloqueado. */
  reintentarEnSegundos: number;
}

/**
 * Bloqueo por email tras fallos seguidos (FR-010, research R5). Con Redis caído usa la auditoría
 * como respaldo, así que la regla se cumple igual.
 */
export interface ContadorFallos {
  /** `usuarioId` es nulo si el email no está registrado (también se bloquea). */
  estado(emailNormalizado: string, usuarioId: string | null): Promise<EstadoBloqueo>;
  registrarFallo(emailNormalizado: string, usuarioId: string | null): Promise<EstadoBloqueo>;
  /** Login correcto, restablecimiento o activación (FR-010, FR-019). */
  reiniciar(emailNormalizado: string): Promise<void>;
}

export const CONTADOR_FALLOS = Symbol('CONTADOR_FALLOS');

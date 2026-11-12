/**
 * Marca de aceleración `sess:{sid}` en Redis (research R2, principio V). Solo dice "esta sesión se
 * comprobó en PostgreSQL hace menos de 60 s". Si Redis falla, nada lanza: la consulta responde
 * `DESCONOCIDA` y el guard va a PostgreSQL.
 */
export interface SessionCache {
  marcar(sesionId: string): Promise<void>;
  consultar(sesionId: string): Promise<'VALIDA' | 'DESCONOCIDA'>;
  /** Borra las marcas; `false` si Redis no respondió (caducan solas en 60 s). */
  borrar(sesionIds: string[]): Promise<boolean>;
}

export const SESSION_CACHE = Symbol('SESSION_CACHE');

export const TTL_MARCA_SESION_SEGUNDOS = 60;

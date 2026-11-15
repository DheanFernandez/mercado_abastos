/** Datos de la petición que necesitan los casos de uso para auditar (FR-035). Sin NestJS. */
export interface ContextoPeticion {
  ip: string | null;
  requestId: string | null;
  userAgent: string | null;
  /** Método HTTP y ruta sin query (spec 002: auditoría de un acceso denegado a un puesto, RB-01). */
  metodo?: string;
  ruta?: string;
}

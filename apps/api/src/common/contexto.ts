/** Datos de la petición que necesitan los casos de uso para auditar (FR-035). Sin NestJS. */
export interface ContextoPeticion {
  ip: string | null;
  requestId: string | null;
  userAgent: string | null;
}

/**
 * Contenido del trabajo de recuperación (research R4): el email ya normalizado y la IP y el
 * `request_id` de la petición, para que el worker los guarde en la auditoría (FR-035). Ni token ni
 * datos de la cuenta.
 */
export interface SolicitudRecuperacion {
  email: string;
  ip: string | null;
  requestId: string | null;
}

/** Cola de solicitudes de recuperación de contraseña (research R4). */
export interface ColaRecuperacion {
  agregar(solicitud: SolicitudRecuperacion): Promise<void>;
}

export const COLA_RECUPERACION = Symbol('COLA_RECUPERACION');

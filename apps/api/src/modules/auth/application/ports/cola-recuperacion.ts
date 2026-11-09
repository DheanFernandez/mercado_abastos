/**
 * Cola de solicitudes de recuperación de contraseña (research R4). El trabajo lleva solo el email ya
 * normalizado: ni token, ni IP, ni datos de la cuenta.
 */
export interface ColaRecuperacion {
  agregar(email: string): Promise<void>;
}

export const COLA_RECUPERACION = Symbol('COLA_RECUPERACION');

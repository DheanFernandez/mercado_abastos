export interface Correo {
  para: string;
  asunto: string;
  /** Clase de correo (`activacion`, `recuperacion`); nombra el archivo del buzón local (FR-042). */
  tipo?: string;
  html: string;
  texto: string;
}

/** Puerto de envío (research R7, principio X): consola en desarrollo, Brevo en producción. */
export interface EmailSender {
  enviar(correo: Correo): Promise<void>;
}

export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

/** El proveedor no aceptó el correo; la cola lo reintenta con espera exponencial. */
export class ErrorEnvioReintentable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErrorEnvioReintentable';
  }
}

import type { AppConfig } from '../../../config/env.schema.js';
import {
  ErrorEnvioReintentable,
  type Correo,
  type EmailSender,
} from '../application/email-sender.port.js';

const URL_BREVO = 'https://api.brevo.com/v3/smtp/email';
const TIEMPO_LIMITE_MS = 10_000;

/** Adaptador de producción: API HTTP transaccional de Brevo, sin SDK (research R7). */
export class BrevoEmailSender implements EmailSender {
  constructor(
    private readonly config: Pick<AppConfig, 'BREVO_API_KEY' | 'EMAIL_FROM' | 'EMAIL_FROM_NAME'>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async enviar(correo: Correo): Promise<void> {
    let respuesta: Response;
    try {
      respuesta = await this.fetchFn(URL_BREVO, {
        method: 'POST',
        headers: {
          'api-key': this.config.BREVO_API_KEY ?? '',
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { email: this.config.EMAIL_FROM, name: this.config.EMAIL_FROM_NAME },
          to: [{ email: correo.para }],
          subject: correo.asunto,
          htmlContent: correo.html,
          textContent: correo.texto,
        }),
        signal: AbortSignal.timeout(TIEMPO_LIMITE_MS),
      });
    } catch (error) {
      const motivo = error instanceof Error ? error.message || error.name : String(error);
      throw new ErrorEnvioReintentable(`Brevo no respondió: ${motivo}`);
    }
    if (!respuesta.ok) {
      // Solo el estado: el cuerpo de error puede repetir datos del correo.
      throw new ErrorEnvioReintentable(`Brevo rechazó el correo con estado ${respuesta.status}`);
    }
  }
}

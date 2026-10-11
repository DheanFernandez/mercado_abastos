import { Logger } from '@nestjs/common';
import type { Correo, EmailSender } from '../application/email-sender.port.js';

const MAX_GUARDADOS = 100;

/**
 * Adaptador de desarrollo y pruebas (EMAIL_PROVIDER=console, research R7): escribe el correo en el
 * log y guarda los últimos en memoria para que las pruebas lean el enlace. Nunca se usa en
 * producción.
 */
export class ConsoleEmailSender implements EmailSender {
  private readonly logger = new Logger(ConsoleEmailSender.name);
  readonly enviados: Correo[] = [];

  async enviar(correo: Correo): Promise<void> {
    this.enviados.push(correo);
    if (this.enviados.length > MAX_GUARDADOS) this.enviados.shift();
    this.logger.log(`Correo para ${correo.para}: ${correo.asunto}\n${correo.texto}`);
  }

  ultimoPara(para: string): Correo | undefined {
    return this.enviados.findLast((correo) => correo.para === para);
  }
}

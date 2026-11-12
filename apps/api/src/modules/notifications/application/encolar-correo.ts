import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Correo } from './email-sender.port.js';

/** Cola de correo (BullMQ `email`). El envío real ocurre fuera de la petición. */
export interface ColaCorreo {
  agregar(correo: Correo): Promise<void>;
}

export const COLA_CORREO = Symbol('COLA_CORREO');

export const TIEMPO_LIMITE_ENCOLADO_MS = 2000;

export type ResultadoEncolado = 'ENCOLADO' | 'NO_ENCOLADO';

/**
 * Encola un correo sin bloquear nunca el flujo principal (principio X, research R7). Si Redis
 * falla o tarda más de 2 s, devuelve `NO_ENCOLADO`: el caso de uso lo audita y la persona puede
 * pedir otro enlace (o el admin reenviarlo).
 */
@Injectable()
export class EncolarCorreo {
  private readonly logger = new Logger(EncolarCorreo.name);

  constructor(@Inject(COLA_CORREO) private readonly cola: ColaCorreo) {}

  async encolar(correo: Correo): Promise<ResultadoEncolado> {
    let temporizador: NodeJS.Timeout | undefined;
    const limite = new Promise<never>((_, reject) => {
      temporizador = setTimeout(
        () => reject(new Error(`sin respuesta en ${TIEMPO_LIMITE_ENCOLADO_MS} ms`)),
        TIEMPO_LIMITE_ENCOLADO_MS,
      );
    });
    try {
      await Promise.race([this.cola.agregar(correo), limite]);
      return 'ENCOLADO';
    } catch (error) {
      // Sin el contenido: el correo lleva el enlace con el token.
      const motivo = error instanceof Error ? error.message || error.name : String(error);
      this.logger.warn(`No se pudo encolar el correo "${correo.asunto}": ${motivo}`);
      return 'NO_ENCOLADO';
    } finally {
      clearTimeout(temporizador);
    }
  }
}

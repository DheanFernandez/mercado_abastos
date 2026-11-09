import { Inject, Injectable, Logger } from '@nestjs/common';
import { conTiempoLimite } from '../../../common/con-tiempo-limite.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { TIEMPO_LIMITE_ENCOLADO_MS } from '../../notifications/application/encolar-correo.js';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { COLA_RECUPERACION, type ColaRecuperacion } from './ports/cola-recuperacion.js';

/**
 * Solicitud de un enlace de recuperación (H7, FR-017). Siempre hace lo mismo: encola un trabajo con el
 * email normalizado, la IP y el `request_id` y vuelve. No busca la cuenta ni deja trabajo en la memoria del proceso (principio
 * VI), así que la respuesta no depende de si el email existe ni tarda distinto. Quien busca la
 * cuenta, emite el enlace, envía el correo y audita es el worker (`ProcesarRecuperacionUseCase`).
 *
 * Si el trabajo no puede encolarse (Redis no disponible) lanza `SERVICIO_NO_DISPONIBLE` (503), igual para
 * cualquier email, y deja el error en el log sin el email (research R4).
 */
@Injectable()
export class SolicitarRecuperacionUseCase {
  private readonly logger = new Logger(SolicitarRecuperacionUseCase.name);

  constructor(@Inject(COLA_RECUPERACION) private readonly cola: ColaRecuperacion) {}

  /** `email` ya normalizado por el esquema. */
  async solicitar(email: string, ctx: ContextoPeticion): Promise<void> {
    try {
      await conTiempoLimite(
        this.cola.agregar({ email, ip: ctx.ip, requestId: ctx.requestId }),
        TIEMPO_LIMITE_ENCOLADO_MS,
      );
    } catch (error) {
      // Sin el email: solo la causa.
      const motivo = error instanceof Error ? error.message || error.name : String(error);
      this.logger.error(`No se pudo encolar una solicitud de recuperación: ${motivo}`);
      throw new ErrorDominio(
        'SERVICIO_NO_DISPONIBLE',
        'El servicio no está disponible en este momento. Inténtalo de nuevo en unos minutos.',
      );
    }
  }
}

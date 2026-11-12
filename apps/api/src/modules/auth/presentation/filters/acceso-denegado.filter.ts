import {
  Catch,
  Inject,
  Injectable,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request } from 'express';
import { MAX_RUTA_AUDITADA, textoAuditable } from '../../../../common/domain/texto-auditado.js';
import { HttpExceptionFilter } from '../../../../common/http/http-exception.filter.js';
import { redactSecrets } from '../../../../common/redact.js';
import {
  AUDIT_RECORDER,
  type AuditRecorder,
} from '../../../audit/application/audit-recorder.port.js';
import { AccesoDenegadoException } from '../guards/roles.guard.js';

/**
 * Audita como ACCESO_DENEGADO los 403 de rol no permitido (FR-032) y luego responde con el
 * formato uniforme. Se registra fuera de transacción: el intento no cambió nada. Si la auditoría
 * falla, se deja constancia en el log y la respuesta sigue siendo el 403.
 *
 * Solo captura `AccesoDenegadoException` (la que lanza RolesGuard): otros 403, como
 * CUENTA_SUSPENDIDA en el login, no son un acceso denegado por permiso (data-model, audit_log).
 */
@Catch(AccesoDenegadoException)
@Injectable()
export class AccesoDenegadoFilter implements ExceptionFilter {
  private readonly logger = new Logger(AccesoDenegadoFilter.name);
  private readonly respuesta = new HttpExceptionFilter();

  constructor(@Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder) {}

  async catch(exception: AccesoDenegadoException, host: ArgumentsHost): Promise<void> {
    const req = host.switchToHttp().getRequest<Request>();
    // La ruta la escribe quien hace la petición: se recorta (spec 002, aclaración FR-026).
    const ruta = textoAuditable(exception.ruta, MAX_RUTA_AUDITADA);
    try {
      await this.auditoria.registrar({
        accion: 'ACCESO_DENEGADO',
        actorId: req.usuario?.id ?? null,
        actorRol: req.usuario?.rol ?? null,
        entidadTipo: 'RUTA',
        entidadId: ruta,
        resultado: 'RECHAZADO',
        detalles: {
          metodo: exception.metodo,
          ruta,
          rolesPermitidos: [...exception.rolesPermitidos],
        },
        ip: req.contexto?.ip ?? null,
        requestId: req.contexto?.requestId ?? null,
      });
    } catch (error) {
      const mensaje = error instanceof Error ? error.message || error.name : String(error);
      this.logger.error(
        `No se pudo auditar el acceso denegado a ${exception.metodo} ${ruta}: ${redactSecrets(mensaje)}`,
      );
    }
    this.respuesta.catch(exception, host);
  }
}

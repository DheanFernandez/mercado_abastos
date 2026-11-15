import { Inject, Injectable } from '@nestjs/common';
import type { AccionAuditoria, Rol } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import type { DbTx } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';

/** Usuario que ejecuta un caso de uso (el `UsuarioAutenticado` de la petición encaja). */
export interface Actor {
  id: string;
  rol: Rol;
}

export type EntidadCatalogo = 'CATEGORIA' | 'PRODUCTO';

/**
 * Atajo sobre el puerto `AuditRecorder` para las acciones de catalog (FR-026). Con `tx` el registro se
 * confirma o se revierte con la operación; los detalles se validan contra `DETALLES_POR_ACCION`.
 */
@Injectable()
export class AuditoriaCatalogo {
  constructor(@Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder) {}

  registrar(
    datos: {
      accion: AccionAuditoria;
      entidad: EntidadCatalogo;
      entidadId: string;
      detalles: Record<string, unknown>;
    },
    actor: Actor,
    ctx: ContextoPeticion,
    tx?: DbTx,
  ): Promise<void> {
    return this.auditoria.registrar(
      {
        accion: datos.accion,
        actorId: actor.id,
        actorRol: actor.rol,
        entidadTipo: datos.entidad,
        entidadId: datos.entidadId,
        resultado: 'OK',
        detalles: datos.detalles,
        ip: ctx.ip,
        requestId: ctx.requestId,
      },
      tx,
    );
  }
}

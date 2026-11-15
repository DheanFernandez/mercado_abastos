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

export type EntidadMercado = 'SECTOR' | 'PUESTO' | 'TIENDA';

/**
 * Atajo sobre el puerto `AuditRecorder` para las acciones de market (FR-029). Con `tx` el registro se
 * confirma o se revierte con la operación (FR-030); sin `tx`, se escribe al momento (rechazos).
 */
@Injectable()
export class AuditoriaMercado {
  constructor(@Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder) {}

  registrar(
    datos: {
      accion: AccionAuditoria;
      entidad: EntidadMercado;
      entidadId: string;
      detalles: Record<string, unknown>;
      resultado?: 'OK' | 'RECHAZADO';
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
        resultado: datos.resultado ?? 'OK',
        detalles: datos.detalles,
        ip: ctx.ip,
        requestId: ctx.requestId,
      },
      tx,
    );
  }
}

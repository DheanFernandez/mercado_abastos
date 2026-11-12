import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, gt, gte, inArray, or, sql, type SQL } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type { DbTx } from '../../../database/transaction.js';
import type { AuditRecorder } from '../application/audit-recorder.port.js';
import type { ConsultaFallos, ConsultasAuditoria } from '../application/contar-fallos-recientes.js';
import { crearEntradaAuditoria, type DatosEntradaAuditoria } from '../domain/entrada-auditoria.js';
import { auditLog } from './schema.js';

/**
 * Único acceso a `audit_log`: solo INSERT y consultas. UPDATE, DELETE y TRUNCATE los rechaza además
 * la propia BD (triggers de la migración, FR-036).
 */
@Injectable()
export class AuditLogRepository implements AuditRecorder, ConsultasAuditoria {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async registrar(datos: DatosEntradaAuditoria, tx?: DbTx): Promise<void> {
    const entrada = crearEntradaAuditoria(datos);
    await (tx ?? this.db).insert(auditLog).values({
      actorId: entrada.actorId,
      actorRole: entrada.actorRol,
      action: entrada.accion,
      entityType: entrada.entidadTipo,
      entityId: entrada.entidadId,
      ip: entrada.ip,
      result: entrada.resultado,
      details: entrada.detalles,
      requestId: entrada.requestId,
    });
  }

  async contarFallos(consulta: ConsultaFallos): Promise<number> {
    const condiciones: SQL[] = [
      eq(auditLog.entityType, 'EMAIL'),
      eq(auditLog.entityId, consulta.email),
      gte(auditLog.occurredAt, consulta.desde),
      or(
        ...consulta.fallos.map((fallo) =>
          and(
            eq(auditLog.action, fallo.accion),
            eq(auditLog.result, 'RECHAZADO'),
            sql`${auditLog.details}->>'causa' = ${fallo.causa}`,
          ),
        ),
      )!,
    ];
    if (consulta.usuarioId) {
      const ultimoReinicio = this.db
        .select({ en: sql`max(${auditLog.occurredAt})` })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.entityType, 'USUARIO'),
            eq(auditLog.entityId, consulta.usuarioId),
            inArray(auditLog.action, consulta.reinicios),
            eq(auditLog.result, 'OK'),
          ),
        );
      condiciones.push(
        gt(auditLog.occurredAt, sql`coalesce((${ultimoReinicio}), '-infinity'::timestamptz)`),
      );
    }
    const [fila] = await this.db
      .select({ total: count() })
      .from(auditLog)
      .where(and(...condiciones));
    return fila?.total ?? 0;
  }
}

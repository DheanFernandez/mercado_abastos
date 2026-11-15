import { Module } from '@nestjs/common';
import { AUDIT_RECORDER } from './application/audit-recorder.port.js';
import {
  CONSULTAS_AUDITORIA,
  ContarFallosRecientes,
} from './application/contar-fallos-recientes.js';
import { AuditLogRepository } from './infrastructure/audit-log.repository.js';

/** Auditoría inmutable (RB-12). Exporta solo el puerto `AuditRecorder` y el contador de fallos. */
@Module({
  providers: [
    AuditLogRepository,
    { provide: AUDIT_RECORDER, useExisting: AuditLogRepository },
    { provide: CONSULTAS_AUDITORIA, useExisting: AuditLogRepository },
    ContarFallosRecientes,
  ],
  exports: [AUDIT_RECORDER, ContarFallosRecientes],
})
export class AuditModule {}

import type { DbTx } from '../../../database/transaction.js';
import type { DatosEntradaAuditoria } from '../domain/entrada-auditoria.js';

export type { DatosEntradaAuditoria } from '../domain/entrada-auditoria.js';

/**
 * Puerto público del módulo audit (RB-12). Los demás módulos auditan solo a través de él y nunca
 * escriben en `audit_log` directamente (principio II).
 *
 * - Con `tx`, el registro se escribe dentro de la transacción del caso de uso: si esta se revierte,
 *   el registro también (FR-038).
 * - Sin `tx`, se escribe al momento; es lo que se usa para acciones rechazadas, en las que no hay
 *   ningún cambio que revertir (research R6).
 */
export interface AuditRecorder {
  registrar(datos: DatosEntradaAuditoria, tx?: DbTx): Promise<void>;
}

export const AUDIT_RECORDER = Symbol('AUDIT_RECORDER');

import { ACCIONES_AUDITORIA, type AccionAuditoria } from '@mercado/shared';
import { sanearDetalles } from './sanear-detalles.js';

export type ResultadoAuditoria = 'OK' | 'RECHAZADO';

/** Registro de auditoría de una acción crítica (RB-12, FR-035). */
export interface EntradaAuditoria {
  /** Usuario que actúa; nulo si es un visitante. */
  actorId: string | null;
  /** Rol del actor en ese momento. */
  actorRol: string | null;
  accion: AccionAuditoria;
  /** `USUARIO`, `SESION`, `EMAIL`, `RUTA`… */
  entidadTipo: string;
  entidadId: string;
  resultado: ResultadoAuditoria;
  detalles: Record<string, unknown>;
  ip: string | null;
  requestId: string | null;
}

export type DatosEntradaAuditoria = Pick<
  EntradaAuditoria,
  'accion' | 'entidadTipo' | 'entidadId' | 'resultado'
> &
  Partial<Pick<EntradaAuditoria, 'actorId' | 'actorRol' | 'detalles' | 'ip' | 'requestId'>>;

const RESULTADOS: readonly string[] = ['OK', 'RECHAZADO'];

/** Error de programación: una entrada incompleta nunca debe llegar a la BD. */
export class EntradaAuditoriaInvalida extends Error {
  constructor(motivo: string) {
    super(`Entrada de auditoría inválida: ${motivo}`);
    this.name = 'EntradaAuditoriaInvalida';
  }
}

/** Valida los datos obligatorios de FR-035 y elimina cualquier secreto de `detalles` (FR-037). */
export function crearEntradaAuditoria(datos: DatosEntradaAuditoria): EntradaAuditoria {
  if (!(ACCIONES_AUDITORIA as readonly string[]).includes(datos.accion)) {
    throw new EntradaAuditoriaInvalida(`acción desconocida "${String(datos.accion)}"`);
  }
  if (!datos.entidadTipo?.trim()) throw new EntradaAuditoriaInvalida('falta el tipo de entidad');
  if (!datos.entidadId?.trim()) throw new EntradaAuditoriaInvalida('falta el id de entidad');
  if (!RESULTADOS.includes(datos.resultado)) {
    throw new EntradaAuditoriaInvalida('el resultado debe ser OK o RECHAZADO');
  }
  return {
    actorId: datos.actorId ?? null,
    actorRol: datos.actorRol ?? null,
    accion: datos.accion,
    entidadTipo: datos.entidadTipo,
    entidadId: datos.entidadId,
    resultado: datos.resultado,
    detalles: sanearDetalles(datos.detalles ?? {}),
    ip: datos.ip ?? null,
    requestId: datos.requestId ?? null,
  };
}

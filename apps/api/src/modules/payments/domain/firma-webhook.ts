import { createHmac, timingSafeEqual } from 'node:crypto';

// Validación de la firma de las notificaciones de Mercado Pago (spec 008, research R4). Sin NestJS, BD ni red.
// Cabecera `x-signature: ts=<epoch>,v1=<hex>`; manifiesto `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`;
// HMAC-SHA256 hexadecimal con la clave secreta del webhook. La firma no cubre el cuerpo.

export type MotivoFirmaInvalida = 'CABECERAS' | 'FIRMA' | 'TS_ANTIGUO';

export type ResultadoFirma = { valida: true } | { valida: false; motivo: MotivoFirmaInvalida };

export interface EntradaFirma {
  xSignature: string | undefined;
  xRequestId: string | undefined;
  /** `data.id` de la query de la notificación. */
  dataId: string | undefined;
  secreto: string;
  /** Hora actual en milisegundos (se inyecta para poder probar). */
  ahoraMs: number;
  /** Antigüedad máxima admitida de `ts`. Por defecto 10 minutos. */
  toleranciaMs?: number;
}

export const TOLERANCIA_FIRMA_MS = 10 * 60_000;

/** `data.id` siempre en minúsculas (decisión del usuario; los de pagos son numéricos y no cambian). */
export function normalizarDataId(dataId: string): string {
  return dataId.trim().toLowerCase();
}

export function construirManifiesto(dataId: string, requestId: string, ts: string): string {
  return `id:${normalizarDataId(dataId)};request-id:${requestId};ts:${ts};`;
}

export function calcularFirma(secreto: string, manifiesto: string): string {
  return createHmac('sha256', secreto).update(manifiesto).digest('hex');
}

function partesDeFirma(cabecera: string): { ts?: string; v1?: string } {
  const partes: { ts?: string; v1?: string } = {};
  for (const trozo of cabecera.split(',')) {
    const igual = trozo.indexOf('=');
    if (igual < 1) continue;
    const clave = trozo.slice(0, igual).trim().toLowerCase();
    const valor = trozo.slice(igual + 1).trim();
    if (clave === 'ts') partes.ts = valor;
    if (clave === 'v1') partes.v1 = valor;
  }
  return partes;
}

/** `ts` puede venir en segundos o en milisegundos; por debajo de 1e11 son segundos. */
function tsEnMs(ts: string): number | null {
  if (!/^\d{9,16}$/.test(ts)) return null;
  const n = Number(ts);
  return n < 1e11 ? n * 1000 : n;
}

export function validarFirma(entrada: EntradaFirma): ResultadoFirma {
  const { xSignature, xRequestId, dataId } = entrada;
  if (!xSignature?.trim() || !xRequestId?.trim() || !dataId?.trim()) {
    return { valida: false, motivo: 'CABECERAS' };
  }
  const { ts, v1 } = partesDeFirma(xSignature);
  if (!ts || !v1) return { valida: false, motivo: 'CABECERAS' };

  const esperada = Buffer.from(
    calcularFirma(entrada.secreto, construirManifiesto(dataId, xRequestId, ts)),
    'utf8',
  );
  const recibida = Buffer.from(v1.toLowerCase(), 'utf8');
  // Longitud distinta: inválida sin comparar (timingSafeEqual lanzaría).
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) {
    return { valida: false, motivo: 'FIRMA' };
  }

  const tsMs = tsEnMs(ts);
  const tolerancia = entrada.toleranciaMs ?? TOLERANCIA_FIRMA_MS;
  if (tsMs === null || Math.abs(entrada.ahoraMs - tsMs) > tolerancia) {
    return { valida: false, motivo: 'TS_ANTIGUO' };
  }
  return { valida: true };
}

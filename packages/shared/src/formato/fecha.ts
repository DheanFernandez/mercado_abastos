// Mes abreviado propio (y no el de Intl) para que el resultado no cambie con la versión de ICU del navegador o de Node.
const MESES = [
  'ene.',
  'feb.',
  'mar.',
  'abr.',
  'may.',
  'jun.',
  'jul.',
  'ago.',
  'sep.',
  'oct.',
  'nov.',
  'dic.',
] as const;

const PARTES = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Lima',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
});

/** "2026-12-04T22:12:00Z" → "4 dic. 2026, 5:12 p. m." (hora de Lima, es-PE). Fecha inválida → "". */
export function formatearFecha(iso: string | Date): string {
  const fecha = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(fecha.getTime())) return '';
  const p: Record<string, number> = {};
  for (const parte of PARTES.formatToParts(fecha)) {
    if (parte.type !== 'literal') p[parte.type] = Number(parte.value);
  }
  const hora24 = (p['hour'] ?? 0) % 24;
  const hora12 = hora24 % 12 === 0 ? 12 : hora24 % 12;
  const minuto = String(p['minute'] ?? 0).padStart(2, '0');
  const mes = MESES[(p['month'] ?? 1) - 1];
  return `${p['day']} ${mes} ${p['year']}, ${hora12}:${minuto} ${hora24 < 12 ? 'a. m.' : 'p. m.'}`;
}

/** "3.50" o "3,5" → 350 céntimos; `null` si no es un monto en soles con hasta 2 decimales (FR-005). */
export function solesACentimos(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(limpio)) return null;
  const [enteros = '0', decimales = ''] = limpio.split('.');
  return Number(enteros) * 100 + Number(decimales.padEnd(2, '0'));
}

/** 350 → "3.50" (para mostrar en el campo de edición). */
export function centimosASoles(centimos: number): string {
  return `${Math.trunc(centimos / 100)}.${String(centimos % 100).padStart(2, '0')}`;
}

/** 350 → "S/ 3.50". */
export function formatoPrecio(centimos: number): string {
  return `S/ ${centimosASoles(centimos)}`;
}

/** Cantidad con su unidad: "8.500 kg" o "12 unidades" (en unidades se quitan los decimales). */
export function formatoStock(stock: string, modo: 'POR_UNIDAD' | 'POR_KILO'): string {
  if (modo === 'POR_KILO') return `${stock} kg`;
  const entero = stock.split('.')[0] ?? '0';
  return `${entero} ${entero === '1' ? 'unidad' : 'unidades'}`;
}

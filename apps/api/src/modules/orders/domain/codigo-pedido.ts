// Código legible de pedido "AYM-" + 6 símbolos (spec 011, FR-021). Alfabeto de 30 símbolos sin los ambiguos
// 0/O/1/I/L (ni U, para evitar confusiones con V). Sin NestJS ni BD: la fuente de verdad del código es SQL
// (`generar_codigo_pedido`), y este módulo sirve a la validación de entrada, las pruebas y las semillas.

export const ALFABETO_CODIGO = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const PREFIJO_CODIGO = 'AYM-';
export const LONGITUD_CODIGO = 6;
export const CODIGO_PEDIDO_REGEX = /^AYM-[2-9A-HJKMNP-TV-Z]{6}$/;

export const esCodigoPedido = (valor: string): boolean => CODIGO_PEDIDO_REGEX.test(valor);

/**
 * Normaliza lo que escribe el admin al buscar: mayúsculas, sin espacios y con el prefijo restaurado
 * ("aym-ab12cd" → "AYM-AB12CD"; "ab12cd" → "AYM-AB12CD"; "ab1" → "AYM-AB1", prefijo parcial).
 * Devuelve `null` si queda vacío o contiene símbolos que ningún código puede tener.
 */
export function normalizarCodigoBusqueda(entrada: string): string | null {
  let valor = entrada.replace(/\s+/g, '').toUpperCase();
  if (valor.startsWith('AYM-')) valor = valor.slice(4);
  else if (valor.startsWith('AYM')) valor = valor.slice(3);
  if (valor === '' || valor.length > LONGITUD_CODIGO) return null;
  for (const c of valor) if (!ALFABETO_CODIGO.includes(c)) return null;
  return PREFIJO_CODIGO + valor;
}

/** Genera un código con la fuente de azar indicada (`azar() ∈ [0, 1)`). Inyectable para probar el alfabeto. */
export function generarCodigoPedido(azar: () => number = Math.random): string {
  let cuerpo = '';
  for (let i = 0; i < LONGITUD_CODIGO; i++) {
    cuerpo += ALFABETO_CODIGO[Math.floor(azar() * ALFABETO_CODIGO.length)];
  }
  return PREFIJO_CODIGO + cuerpo;
}

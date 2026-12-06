/** 950 → "S/ 9.50"; 123456 → "S/ 1,234.56". Recibe céntimos enteros; un valor no entero se redondea al céntimo. */
export function formatearMoneda(centimos: number): string {
  const total = Math.round(Math.abs(centimos));
  const soles = Math.trunc(total / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const resto = String(total % 100).padStart(2, '0');
  return `${centimos < 0 && total > 0 ? '-' : ''}S/ ${soles}.${resto}`;
}

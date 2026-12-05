import { formatearMoneda } from '@mercado/shared';

/** Precio en soles con el formato único `S/ 9.50`; `unidad` añade "/ kg", "/ unidad", etc. */
export function PriceTag({
  centimos,
  unidad,
  className = '',
}: {
  centimos: number;
  unidad?: string;
  className?: string;
}) {
  return (
    <span className={`font-extrabold tabular-nums ${className}`}>
      {formatearMoneda(centimos)}
      {unidad && <span className="ml-1 text-xs font-medium text-secundario">/ {unidad}</span>}
    </span>
  );
}

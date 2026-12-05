import { ORDENES_PRODUCTOS, type OrdenProductos } from '@mercado/shared';

const ROTULOS: Record<OrdenProductos, string> = {
  recientes: 'Más recientes',
  precio_asc: 'Precio: menor a mayor',
  precio_desc: 'Precio: mayor a menor',
  nombre: 'Nombre (A–Z)',
};

/** Título del listado, "N productos" (el total de la API) y el selector "Ordenar por". */
export function BarraOrden({
  titulo,
  total,
  orden,
  alCambiar,
}: {
  titulo: string;
  total: number | null;
  orden: OrdenProductos;
  alCambiar: (orden: OrdenProductos) => void;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="titulo-ambar text-xl font-extrabold">{titulo}</h2>
        {total !== null && (
          <p data-testid="total-productos" className="text-sm text-secundario">
            {total} {total === 1 ? 'producto' : 'productos'}
          </p>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm font-bold">
        Ordenar por
        <select
          data-testid="ordenar-por"
          value={orden}
          onChange={(e) => alCambiar(e.target.value as OrdenProductos)}
          className="h-11 rounded-control border border-borde bg-background px-3 text-sm font-medium"
        >
          {ORDENES_PRODUCTOS.map((o) => (
            <option key={o} value={o}>
              {ROTULOS[o]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

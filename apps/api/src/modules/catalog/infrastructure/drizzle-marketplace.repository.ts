import { Inject, Injectable } from '@nestjs/common';
import type { ModoVenta } from '@mercado/shared';
import { sql, type SQL } from 'drizzle-orm';
import { CatalogoCache } from '../../../common/http/catalogo-cache.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type {
  DetalleProductoPublico,
  FilaProductoPublico,
  FiltroBase,
  FiltroPublico,
  MarketplaceRepository,
} from '../application/ports/marketplace.repository.js';
import { esUuid } from '../domain/identificador.js';
import { aMilesimas } from '../domain/producto.js';

// Lecturas públicas con SQL explícito (specs 005+006, research R8 y R9). La visibilidad sale SIEMPRE de la
// vista `v_puestos_publicos` (puesto ACTIVO + comerciante ACTIVA) y `p.status = 'ACTIVO'`; ningún camino
// la omite. Todo el texto del usuario va como parámetro.

type FilaSql = {
  id: string;
  name: string;
  presentation: string;
  sale_mode: ModoVenta;
  price_cents: number;
  stock: string;
  search_name: string;
  image_path: string | null;
  stall_id: string;
  stall_code: string;
  store_name: string;
  sector_name: string | null;
  created_at_text: string;
  category_id: string;
  category_name: string;
  category_slug: string;
  category_image: string | null;
  category_order: number;
};

const COLUMNAS = sql.raw(`
  p.id, p.name, p.presentation, p.sale_mode, p.price_cents, p.stock, p.search_name,
  p.created_at::text AS created_at_text,
  vp.stall_id, vp.code AS stall_code, vp.name AS store_name, vp.sector_name,
  c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
  c.image_url AS category_image, c.sort_order AS category_order,
  (SELECT pi.path FROM product_images pi WHERE pi.product_id = p.id AND pi.is_primary LIMIT 1) AS image_path`);

// Toda lectura une la vista pública (visibilidad) con la categoría del producto.
const ORIGEN = sql.raw(`
        FROM products p
        JOIN v_puestos_publicos vp ON vp.stall_id = p.stall_id
        JOIN categories c ON c.id = p.category_id`);

const aFila = (f: FilaSql): FilaProductoPublico => ({
  id: f.id,
  nombre: f.name,
  presentacion: f.presentation,
  modoVenta: f.sale_mode,
  precioCentimos: f.price_cents,
  stockMilesimas: aMilesimas(f.stock),
  nombreBusqueda: f.search_name,
  imagenPrincipal: f.image_path,
  puestoId: f.stall_id,
  puestoCodigo: f.stall_code,
  tiendaNombre: f.store_name,
  sectorNombre: f.sector_name,
  creadoEnTexto: f.created_at_text,
  categoria: {
    id: f.category_id,
    nombre: f.category_name,
    slug: f.category_slug,
    imagenUrl: f.category_image,
    orden: f.category_order,
  },
});

/** Condiciones comunes del listado y del total: visibilidad, tienda, categoría y texto. */
function condicionesBase(filtro: FiltroBase): SQL[] {
  const condiciones: SQL[] = [sql`p.status = 'ACTIVO'`];
  if (filtro.puestoId) condiciones.push(sql`p.stall_id = ${filtro.puestoId}::uuid`);
  if (filtro.categoriaId) condiciones.push(sql`p.category_id = ${filtro.categoriaId}::uuid`);
  if (filtro.categoriaSlug) condiciones.push(sql`c.slug = ${filtro.categoriaSlug}`);
  if (filtro.texto) {
    condiciones.push(
      sql`p.search_name LIKE '%' || normalizar_busqueda(${filtro.texto}) || '%' ESCAPE '\\'`,
    );
  }
  return condiciones;
}

@Injectable()
export class DrizzleMarketplaceRepository implements MarketplaceRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly cache: CatalogoCache,
  ) {}

  async listarProductos(filtro: FiltroPublico): Promise<FilaProductoPublico[]> {
    const condiciones = condicionesBase(filtro);
    const d = filtro.despues;
    // Todos los órdenes terminan en `id`: el recorrido por cursor no repite ni salta filas con valores iguales.
    let orden: SQL;
    switch (filtro.orden) {
      case 'precio_asc':
        orden = sql`p.price_cents, p.id`;
        if (d)
          condiciones.push(sql`(p.price_cents, p.id) > (${Number(d.valor)}::int, ${d.id}::uuid)`);
        break;
      case 'precio_desc':
        orden = sql`p.price_cents DESC, p.id DESC`;
        if (d)
          condiciones.push(sql`(p.price_cents, p.id) < (${Number(d.valor)}::int, ${d.id}::uuid)`);
        break;
      case 'recientes':
        orden = sql`p.created_at DESC, p.id DESC`;
        if (d)
          condiciones.push(sql`(p.created_at, p.id) < (${d.valor}::timestamptz, ${d.id}::uuid)`);
        break;
      default:
        orden = sql`p.search_name, p.id`;
        if (d) condiciones.push(sql`(p.search_name, p.id) > (${d.valor}, ${d.id}::uuid)`);
    }
    const filas = await this.db.execute<FilaSql>(sql`
      SELECT ${COLUMNAS}
        ${ORIGEN}
       WHERE ${sql.join(condiciones, sql` AND `)}
       ORDER BY ${orden}
       LIMIT ${filtro.limite}`);
    return [...filas].map(aFila);
  }

  async contarProductos(filtro: FiltroBase): Promise<number> {
    const clave = `total:${filtro.puestoId ?? '*'}:${filtro.categoriaId ?? filtro.categoriaSlug ?? '*'}:${filtro.texto ?? ''}`;
    if (this.cache.activa) {
      const guardado = await this.cache.leer(clave);
      const valor = guardado === null ? Number.NaN : Number(guardado);
      if (Number.isInteger(valor) && valor >= 0) return valor;
    }
    const filas = await this.db.execute<{ total: number }>(sql`
      SELECT count(*)::int AS total
        ${ORIGEN}
       WHERE ${sql.join(condicionesBase(filtro), sql` AND `)}`);
    const total = filas[0]?.total ?? 0;
    if (this.cache.activa) void this.cache.guardar(clave, String(total));
    return total;
  }

  async categoriaIdPorSlug(slug: string): Promise<string | null> {
    const filas = await this.db.execute<{ id: string }>(sql`
      SELECT id FROM categories WHERE slug = ${slug}`);
    return filas[0]?.id ?? null;
  }

  async buscarProducto(id: string): Promise<DetalleProductoPublico | null> {
    if (!esUuid(id)) return null;
    const filas = await this.db.execute<FilaSql & { description: string | null }>(sql`
      SELECT ${COLUMNAS}, p.description
        ${ORIGEN}
       WHERE p.id = ${id}::uuid AND p.status = 'ACTIVO'`);
    const fila = filas[0];
    if (!fila) return null;
    const imagenes = await this.db.execute<{ path: string; is_primary: boolean }>(sql`
      SELECT path, is_primary FROM product_images
       WHERE product_id = ${id}::uuid
       ORDER BY is_primary DESC, position
       LIMIT 3`);
    return {
      ...aFila(fila),
      descripcion: fila.description,
      imagenes: [...imagenes].map((i) => ({ ruta: i.path, principal: i.is_primary })),
    };
  }

  async consultarPorIds(ids: string[]): Promise<FilaProductoPublico[]> {
    const validos = ids.filter(esUuid);
    if (validos.length === 0) return [];
    const lista = sql.join(
      validos.map((id) => sql`${id}::uuid`),
      sql`, `,
    );
    const filas = await this.db.execute<FilaSql>(sql`
      SELECT ${COLUMNAS}
        ${ORIGEN}
       WHERE p.status = 'ACTIVO' AND p.id IN (${lista})
       ORDER BY p.search_name, p.id`);
    return [...filas].map(aFila);
  }

  async categoriasConProductos() {
    const filas = await this.db.execute<{
      id: string;
      name: string;
      slug: string;
      image_url: string | null;
      sort_order: number;
    }>(sql`
      SELECT c.id, c.name, c.slug, c.image_url, c.sort_order
        FROM categories c
       WHERE EXISTS (
         SELECT 1 FROM products p
           JOIN v_puestos_publicos vp ON vp.stall_id = p.stall_id
          WHERE p.category_id = c.id AND p.status = 'ACTIVO' AND p.stock > 0)
       ORDER BY c.sort_order, normalizar_busqueda(c.name), c.id`);
    return [...filas].map((f) => ({
      id: f.id,
      nombre: f.name,
      slug: f.slug,
      imagenUrl: f.image_url,
      orden: f.sort_order,
    }));
  }

  async tiendaVisible(puestoId: string): Promise<boolean> {
    if (!esUuid(puestoId)) return false;
    const filas = await this.db.execute<{ visible: boolean }>(sql`
      SELECT true AS visible FROM v_puestos_publicos WHERE stall_id = ${puestoId}::uuid`);
    return filas.length > 0;
  }
}

import { Inject, Injectable } from '@nestjs/common';
import type { ModoVenta } from '@mercado/shared';
import { sql, type SQL } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type {
  DetalleProductoPublico,
  FilaProductoPublico,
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
};

const COLUMNAS = sql.raw(`
  p.id, p.name, p.presentation, p.sale_mode, p.price_cents, p.stock, p.search_name,
  vp.stall_id, vp.code AS stall_code, vp.name AS store_name,
  (SELECT pi.path FROM product_images pi WHERE pi.product_id = p.id AND pi.is_primary LIMIT 1) AS image_path`);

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
});

@Injectable()
export class DrizzleMarketplaceRepository implements MarketplaceRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listarProductos(filtro: FiltroPublico): Promise<FilaProductoPublico[]> {
    const condiciones: SQL[] = [sql`p.status = 'ACTIVO'`];
    if (filtro.puestoId) condiciones.push(sql`p.stall_id = ${filtro.puestoId}::uuid`);
    if (filtro.categoriaId) condiciones.push(sql`p.category_id = ${filtro.categoriaId}::uuid`);
    if (filtro.texto) {
      condiciones.push(
        sql`p.search_name LIKE '%' || normalizar_busqueda(${filtro.texto}) || '%' ESCAPE '\\'`,
      );
    }
    if (filtro.despues) {
      condiciones.push(
        sql`(p.search_name, p.id) > (${filtro.despues.nombre}, ${filtro.despues.id}::uuid)`,
      );
    }
    const filas = await this.db.execute<FilaSql>(sql`
      SELECT ${COLUMNAS}
        FROM products p
        JOIN v_puestos_publicos vp ON vp.stall_id = p.stall_id
       WHERE ${sql.join(condiciones, sql` AND `)}
       ORDER BY p.search_name, p.id
       LIMIT ${filtro.limite}`);
    return [...filas].map(aFila);
  }

  async buscarProducto(id: string): Promise<DetalleProductoPublico | null> {
    if (!esUuid(id)) return null;
    const filas = await this.db.execute<
      FilaSql & { description: string | null; category_id: string; category_name: string }
    >(sql`
      SELECT ${COLUMNAS}, p.description, p.category_id, c.name AS category_name
        FROM products p
        JOIN v_puestos_publicos vp ON vp.stall_id = p.stall_id
        JOIN categories c ON c.id = p.category_id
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
      categoriaId: fila.category_id,
      categoriaNombre: fila.category_name,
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
        FROM products p
        JOIN v_puestos_publicos vp ON vp.stall_id = p.stall_id
       WHERE p.status = 'ACTIVO' AND p.id IN (${lista})
       ORDER BY p.search_name, p.id`);
    return [...filas].map(aFila);
  }

  async categoriasConProductos(): Promise<{ id: string; nombre: string }[]> {
    const filas = await this.db.execute<{ id: string; name: string }>(sql`
      SELECT c.id, c.name
        FROM categories c
       WHERE EXISTS (
         SELECT 1 FROM products p
           JOIN v_puestos_publicos vp ON vp.stall_id = p.stall_id
          WHERE p.category_id = c.id AND p.status = 'ACTIVO')
       ORDER BY normalizar_busqueda(c.name), c.id`);
    return [...filas].map((f) => ({ id: f.id, nombre: f.name }));
  }

  async tiendaVisible(puestoId: string): Promise<boolean> {
    if (!esUuid(puestoId)) return false;
    const filas = await this.db.execute<{ visible: boolean }>(sql`
      SELECT true AS visible FROM v_puestos_publicos WHERE stall_id = ${puestoId}::uuid`);
    return filas.length > 0;
  }
}

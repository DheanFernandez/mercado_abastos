import type { ModoVenta } from '@mercado/shared';
import type { CursorProductos, OrdenCursor } from '../../domain/cursor.js';

/** Producto visible en el marketplace con la imagen principal y su tienda (vista `v_puestos_publicos`). */
export interface FilaProductoPublico {
  id: string;
  nombre: string;
  presentacion: string;
  modoVenta: ModoVenta;
  precioCentimos: number;
  stockMilesimas: number;
  /** Nombre normalizado: clave de orden y de cursor. */
  nombreBusqueda: string;
  imagenPrincipal: string | null;
  puestoId: string;
  puestoCodigo: string;
  tiendaNombre: string;
  /** Spec 011: sector del puesto (vista pública de `market`). */
  sectorNombre: string | null;
  /** Spec 011: `created_at` como texto de PostgreSQL (microsegundos): valor de cursor del orden `recientes`. */
  creadoEnTexto: string;
  categoria: { id: string; nombre: string; slug: string; imagenUrl: string | null; orden: number };
}

/** Lo que filtra un listado; el total depende solo de esto (no del orden, la página ni el límite). */
export interface FiltroBase {
  puestoId?: string;
  categoriaId?: string;
  /** Slug de la categoría (spec 011). Un slug inexistente da una lista vacía. */
  categoriaSlug?: string;
  /** Texto ya preparado con `prepararBusqueda` (escapado) o `null`. */
  texto: string | null;
}

export interface FiltroPublico extends FiltroBase {
  orden: OrdenCursor;
  despues: CursorProductos | null;
  /** Se piden `limite + 1` filas para saber si hay otra página. */
  limite: number;
}

export interface DetalleProductoPublico extends FilaProductoPublico {
  descripcion: string | null;
  /** Hasta 3, la principal primero. */
  imagenes: { ruta: string; principal: boolean }[];
}

/**
 * Lecturas públicas del marketplace (specs 005+006). Solo devuelve productos ACTIVOS de puestos visibles
 * (puesto ACTIVO con comerciante ACTIVA, vista de `market`); nunca expone el estado ni nada más.
 */
export interface MarketplaceRepository {
  listarProductos(filtro: FiltroPublico): Promise<FilaProductoPublico[]>;
  buscarProducto(id: string): Promise<DetalleProductoPublico | null>;
  consultarPorIds(ids: string[]): Promise<FilaProductoPublico[]>;
  /** Total de productos visibles que cumplen el filtro (caché 60 s; sin Redis cuenta en PostgreSQL). */
  contarProductos(filtro: FiltroBase): Promise<number>;
  /** Id de la categoría con ese slug, o `null`. */
  categoriaIdPorSlug(slug: string): Promise<string | null>;
  /** Categorías con al menos un producto visible, estén activas o no (research R8), por orden. */
  categoriasConProductos(): Promise<
    { id: string; nombre: string; slug: string; imagenUrl: string | null; orden: number }[]
  >;
  /** ¿Es pública la tienda del puesto? */
  tiendaVisible(puestoId: string): Promise<boolean>;
}

export const MARKETPLACE_REPOSITORY = Symbol('MARKETPLACE_REPOSITORY');

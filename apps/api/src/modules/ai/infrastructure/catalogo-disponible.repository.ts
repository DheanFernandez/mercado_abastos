import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type { CatalogoDisponible, ProductoDisponible } from '../application/asistente.js';

/**
 * Lectura (SELECT) de lo que se puede comprar ahora: producto ACTIVO con stock, de un puesto de la vista
 * pública `v_puestos_publicos`. Mismo criterio que el catálogo público; no escribe nada.
 */
@Injectable()
export class DrizzleCatalogoDisponible implements CatalogoDisponible {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listar(limite: number): Promise<ProductoDisponible[]> {
    const filas = await this.db.execute<{
      id: string;
      name: string;
      presentation: string;
      sale_mode: 'POR_UNIDAD' | 'POR_KILO';
      price_cents: number;
      stock: string;
      stall_id: string;
      stall_code: string;
      store_name: string;
    }>(sql`
      SELECT p.id, p.name, p.presentation, p.sale_mode, p.price_cents, p.stock::text AS stock,
             vp.stall_id, vp.code AS stall_code, vp.name AS store_name
        FROM products p
        JOIN v_puestos_publicos vp ON vp.stall_id = p.stall_id
       WHERE p.status = 'ACTIVO' AND p.stock > 0
       ORDER BY p.name, p.id
       LIMIT ${limite}`);
    return filas.map((f) => ({
      id: f.id,
      nombre: f.name,
      presentacion: f.presentation,
      modoVenta: f.sale_mode,
      precioCentimos: Number(f.price_cents),
      stockMilesimas: Math.round(Number(f.stock) * 1000),
      puestoId: f.stall_id,
      puestoCodigo: f.stall_code,
      puestoNombre: f.store_name,
    }));
  }
}

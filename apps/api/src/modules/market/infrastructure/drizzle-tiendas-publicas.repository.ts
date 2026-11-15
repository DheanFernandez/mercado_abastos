import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, sql } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type {
  TiendaPublicaFila,
  TiendasPublicasRepository,
} from '../application/ports/tiendas-publicas.repository.js';
import { esUuid } from './comun.js';
import { vPuestosPublicos } from './schema.js';

type Fila = typeof vPuestosPublicos.$inferSelect;

const aTienda = (fila: Fila): TiendaPublicaFila => ({
  puestoId: fila.stallId,
  codigo: fila.code,
  nombre: fila.name,
  descripcion: fila.description,
  imagen: fila.imagePath,
  sector: fila.sectorName,
});

/** Lee solo la vista pública de `market`; nunca `stalls`, `stores` ni `users` directamente. */
@Injectable()
export class DrizzleTiendasPublicasRepository implements TiendasPublicasRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listar(): Promise<TiendaPublicaFila[]> {
    const filas = await this.db
      .select()
      .from(vPuestosPublicos)
      .orderBy(asc(sql`normalizar_busqueda(${vPuestosPublicos.name})`), asc(vPuestosPublicos.code));
    return filas.map(aTienda);
  }

  async buscar(puestoId: string): Promise<TiendaPublicaFila | null> {
    if (!esUuid(puestoId)) return null;
    const [fila] = await this.db
      .select()
      .from(vPuestosPublicos)
      .where(eq(vPuestosPublicos.stallId, puestoId));
    return fila ? aTienda(fila) : null;
  }
}

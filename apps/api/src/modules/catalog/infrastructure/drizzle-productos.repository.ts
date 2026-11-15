import { Inject, Injectable } from '@nestjs/common';
import type { EstadoProducto, ModoVenta } from '@mercado/shared';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import { traducirViolacionUnica } from '../../../database/errores.js';
import type { DbTx, Ejecutor } from '../../../database/transaction.js';
import type {
  FiltroProductos,
  NuevoProducto,
  ProductosRepository,
} from '../application/ports/productos.repository.js';
import { aCantidad, aMilesimas, type EdicionProducto } from '../domain/producto.js';
import { esUuid } from '../domain/identificador.js';
import type { Producto } from '../domain/tipos.js';
import { products } from './schema.js';

type FilaProducto = typeof products.$inferSelect;

export const aProducto = (fila: FilaProducto): Producto => ({
  id: fila.id,
  puestoId: fila.stallId,
  categoriaId: fila.categoryId,
  nombre: fila.name,
  descripcion: fila.description,
  modoVenta: fila.saleMode as ModoVenta,
  presentacion: fila.presentation,
  precioCentimos: fila.priceCents,
  estado: fila.status as EstadoProducto,
  stockMilesimas: aMilesimas(fila.stock),
  creadoEn: fila.createdAt,
  actualizadoEn: fila.updatedAt,
});

const NOMBRE_EN_USO = {
  products_stall_nombre_uidx: () =>
    new ErrorDominio(
      'NOMBRE_EN_USO',
      'Ya tienes un producto con ese nombre y esa presentación en este puesto.',
    ),
};

/** Escapa `%`, `_` y `\` para usar el texto buscado dentro de un `LIKE`. */
const escaparLike = (texto: string) => texto.replace(/[\\%_]/g, (c) => `\\${c}`);

@Injectable()
export class DrizzleProductosRepository implements ProductosRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async insertar(datos: NuevoProducto, tx: DbTx): Promise<Producto> {
    try {
      const [fila] = await tx
        .insert(products)
        .values({
          stallId: datos.puestoId,
          categoryId: datos.categoriaId,
          name: datos.nombre,
          description: datos.descripcion,
          saleMode: datos.modoVenta,
          presentation: datos.presentacion,
          priceCents: datos.precioCentimos,
          stock: aCantidad(datos.stockMilesimas),
          updatedBy: datos.usuarioId,
        })
        .returning();
      return aProducto(fila!);
    } catch (error) {
      throw traducirViolacionUnica(error, NOMBRE_EN_USO);
    }
  }

  async listarDePuesto(puestoId: string, filtro: FiltroProductos): Promise<Producto[]> {
    const condiciones: SQL[] = [eq(products.stallId, puestoId)];
    if (filtro.estado) condiciones.push(eq(products.status, filtro.estado));
    if (filtro.categoriaId) condiciones.push(eq(products.categoryId, filtro.categoriaId));
    if (filtro.texto) {
      condiciones.push(
        sql`lower(${products.name}) like ${`%${escaparLike(filtro.texto.toLowerCase())}%`} escape '\\'`,
      );
    }
    const filas = await this.db
      .select()
      .from(products)
      .where(and(...condiciones))
      .orderBy(
        asc(sql`lower(${products.name})`),
        asc(sql`lower(${products.presentation})`),
        asc(products.id),
      );
    return filas.map(aProducto);
  }

  async buscarEnPuesto(
    id: string,
    puestoId: string,
    ejecutor?: Ejecutor,
  ): Promise<Producto | null> {
    if (!esUuid(id) || !esUuid(puestoId)) return null;
    const [fila] = await (ejecutor ?? this.db)
      .select()
      .from(products)
      .where(and(eq(products.id, id), eq(products.stallId, puestoId)));
    return fila ? aProducto(fila) : null;
  }

  async bloquearEnPuesto(id: string, puestoId: string, tx: DbTx): Promise<Producto | null> {
    if (!esUuid(id) || !esUuid(puestoId)) return null;
    const [fila] = await tx
      .select()
      .from(products)
      .where(and(eq(products.id, id), eq(products.stallId, puestoId)))
      .for('update');
    return fila ? aProducto(fila) : null;
  }

  async actualizar(
    id: string,
    campos: EdicionProducto,
    usuarioId: string,
    tx: DbTx,
  ): Promise<Producto> {
    try {
      const [fila] = await tx
        .update(products)
        .set({
          ...(campos.nombre !== undefined && { name: campos.nombre }),
          ...(campos.descripcion !== undefined && { description: campos.descripcion }),
          ...(campos.categoriaId !== undefined && { categoryId: campos.categoriaId }),
          ...(campos.presentacion !== undefined && { presentation: campos.presentacion }),
          ...(campos.precioCentimos !== undefined && { priceCents: campos.precioCentimos }),
          updatedAt: new Date(),
          updatedBy: usuarioId,
        })
        .where(eq(products.id, id))
        .returning();
      return aProducto(fila!);
    } catch (error) {
      throw traducirViolacionUnica(error, NOMBRE_EN_USO);
    }
  }

  async cambiarEstado(
    id: string,
    estado: EstadoProducto,
    usuarioId: string,
    tx: DbTx,
  ): Promise<Producto> {
    const [fila] = await tx
      .update(products)
      .set({ status: estado, updatedAt: new Date(), updatedBy: usuarioId })
      .where(eq(products.id, id))
      .returning();
    return aProducto(fila!);
  }

  async fijarStock(id: string, milesimas: number, usuarioId: string, tx: DbTx): Promise<Producto> {
    const [fila] = await tx
      .update(products)
      .set({ stock: aCantidad(milesimas), updatedAt: new Date(), updatedBy: usuarioId })
      .where(eq(products.id, id))
      .returning();
    return aProducto(fila!);
  }
}

import { Inject, Injectable } from '@nestjs/common';
import type {
  EdicionProductoInput,
  EstadoProducto,
  FiltroProductosInput,
  ProductoInput,
} from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type Transacciones } from '../../../../database/transaction.js';
import type { DbTx } from '../../../../database/transaction.js';
import { AccesoPuestos } from '../../../market/application/acceso-puestos.service.js';
import {
  aCantidad,
  aMilesimas,
  diferenciaProducto,
  normalizarEspacios,
  validarStockPorModo,
  type EdicionProducto,
} from '../../domain/producto.js';
import type { Producto } from '../../domain/tipos.js';
import { AuditoriaCatalogo, type Actor } from '../auditar.js';
import {
  CATEGORIAS_REPOSITORY,
  type CategoriasRepository,
} from '../ports/categorias.repository.js';
import { PRODUCTOS_REPOSITORY, type ProductosRepository } from '../ports/productos.repository.js';
import { exigirPuestoActivo } from '../puesto-operable.js';
import { VistasCatalogo, type VistaProducto, type VistaProductoResumen } from '../vistas.js';

// Casos de uso del comerciante sobre los productos de sus puestos (H2, FR-004 a FR-010). Todos obtienen
// el puesto con AccesoPuestos (RB-01) ANTES de tocar nada; en las escrituras, con el puesto bloqueado
// (`FOR UPDATE`) y la comprobación de puesto ACTIVO (FR-010). Ninguno usa el repositorio de puestos.

export const productoNoEncontrado = () =>
  new ErrorDominio('NO_ENCONTRADO', 'No existe ese producto en este puesto.');

/**
 * La categoría elegida debe existir y estar activa (FR-003). Una categoría inexistente es un dato
 * inválido del cuerpo (400); una inactiva, una regla de negocio (409).
 */
async function exigirCategoriaActiva(
  categorias: CategoriasRepository,
  categoriaId: string,
  tx: DbTx,
): Promise<void> {
  const categoria = await categorias.buscarPorId(categoriaId, tx);
  if (!categoria) {
    throw new ErrorDominio('VALIDACION', 'Revisa los datos ingresados.', {
      campos: [{ campo: 'categoryId', mensaje: 'La categoría no existe.' }],
    });
  }
  if (!categoria.activa) {
    throw new ErrorDominio('OPERACION_NO_PERMITIDA', 'La categoría está desactivada: elige otra.', {
      regla: 'CATEGORIA_INACTIVA',
    });
  }
}

/** Alta de producto ACTIVO en un puesto propio y activo (FR-004). Producto y PRODUCTO_CREADO, juntos. */
@Injectable()
export class CrearProductoUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(PRODUCTOS_REPOSITORY) private readonly productos: ProductosRepository,
    @Inject(CATEGORIAS_REPOSITORY) private readonly categorias: CategoriasRepository,
    private readonly acceso: AccesoPuestos,
    private readonly auditoria: AuditoriaCatalogo,
    private readonly vistas: VistasCatalogo,
  ) {}

  async ejecutar(
    puestoId: string,
    datos: ProductoInput,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaProducto> {
    const producto = await this.transacciones.ejecutar(async (tx): Promise<Producto> => {
      const puesto = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
      exigirPuestoActivo(puesto);
      await exigirCategoriaActiva(this.categorias, datos.categoryId, tx);

      const stockMilesimas = aMilesimas(datos.stock);
      validarStockPorModo(datos.saleMode, stockMilesimas);
      const creado = await this.productos.insertar(
        {
          puestoId,
          categoriaId: datos.categoryId,
          nombre: normalizarEspacios(datos.name),
          descripcion: datos.description ?? null,
          modoVenta: datos.saleMode,
          presentacion: normalizarEspacios(datos.presentation),
          precioCentimos: datos.priceCents,
          stockMilesimas,
          usuarioId: comerciante.id,
        },
        tx,
      );
      await this.auditoria.registrar(
        {
          accion: 'PRODUCTO_CREADO',
          entidad: 'PRODUCTO',
          entidadId: creado.id,
          detalles: {
            puestoId,
            nombre: creado.nombre,
            categoriaId: creado.categoriaId,
            modoVenta: creado.modoVenta,
            precioCentimos: creado.precioCentimos,
            stock: aCantidad(creado.stockMilesimas),
          },
        },
        comerciante,
        ctx,
        tx,
      );
      return creado;
    });
    return this.vistas.producto(producto);
  }
}

/** Productos del puesto propio, con filtros y su imagen principal (FR-009). Lectura: sin exigir ACTIVO. */
@Injectable()
export class ListarProductosUseCase {
  constructor(
    @Inject(PRODUCTOS_REPOSITORY) private readonly productos: ProductosRepository,
    private readonly acceso: AccesoPuestos,
    private readonly vistas: VistasCatalogo,
  ) {}

  async ejecutar(
    puestoId: string,
    filtro: FiltroProductosInput,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaProductoResumen[]> {
    await this.acceso.exigirPropio(puestoId, comerciante, ctx);
    const lista = await this.productos.listarDePuesto(puestoId, {
      estado: filtro.status,
      categoriaId: filtro.categoryId,
      texto: filtro.q,
    });
    return this.vistas.resumenes(lista);
  }
}

/** Un producto del puesto propio con sus imágenes (FR-023: ajeno o inexistente, el mismo 404). */
@Injectable()
export class VerProductoUseCase {
  constructor(
    @Inject(PRODUCTOS_REPOSITORY) private readonly productos: ProductosRepository,
    private readonly acceso: AccesoPuestos,
    private readonly vistas: VistasCatalogo,
  ) {}

  async ejecutar(
    puestoId: string,
    productoId: string,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaProducto> {
    await this.acceso.exigirPropio(puestoId, comerciante, ctx);
    const producto = await this.productos.buscarEnPuesto(productoId, puestoId);
    if (!producto) throw productoNoEncontrado();
    return this.vistas.producto(producto);
  }
}

/**
 * Edita nombre, descripción, categoría, presentación y precio (FR-008). Con el producto bloqueado, solo
 * se escribe y audita lo que cambia de verdad; cambiar de categoría exige una activa (FR-003), pero
 * conservar una inactiva ya asignada es válido.
 */
@Injectable()
export class EditarProductoUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(PRODUCTOS_REPOSITORY) private readonly productos: ProductosRepository,
    @Inject(CATEGORIAS_REPOSITORY) private readonly categorias: CategoriasRepository,
    private readonly acceso: AccesoPuestos,
    private readonly auditoria: AuditoriaCatalogo,
    private readonly vistas: VistasCatalogo,
  ) {}

  async ejecutar(
    puestoId: string,
    productoId: string,
    datos: EdicionProductoInput,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaProducto> {
    const producto = await this.transacciones.ejecutar(async (tx): Promise<Producto> => {
      const puesto = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
      exigirPuestoActivo(puesto);
      const actual = await this.productos.bloquearEnPuesto(productoId, puestoId, tx);
      if (!actual) throw productoNoEncontrado();

      const nuevo: EdicionProducto = {
        ...(datos.name !== undefined && { nombre: normalizarEspacios(datos.name) }),
        ...(datos.description !== undefined && { descripcion: datos.description }),
        ...(datos.categoryId !== undefined && { categoriaId: datos.categoryId }),
        ...(datos.presentation !== undefined && {
          presentacion: normalizarEspacios(datos.presentation),
        }),
        ...(datos.priceCents !== undefined && { precioCentimos: datos.priceCents }),
      };
      const cambios = diferenciaProducto(actual, nuevo);
      if (Object.keys(cambios).length === 0) return actual;

      if (cambios.categoryId) await exigirCategoriaActiva(this.categorias, datos.categoryId!, tx);
      const nuevaFila = await this.productos.actualizar(productoId, nuevo, comerciante.id, tx);
      await this.auditoria.registrar(
        {
          accion: 'PRODUCTO_ACTUALIZADO',
          entidad: 'PRODUCTO',
          entidadId: productoId,
          detalles: { puestoId, cambios },
        },
        comerciante,
        ctx,
        tx,
      );
      return nuevaFila;
    });
    return this.vistas.producto(producto);
  }
}

/**
 * Activa o desactiva (FR-006). No hay borrado. Pedir el estado que ya tiene responde 200 sin cambios ni
 * auditoría; conserva datos, imágenes y stock.
 */
@Injectable()
export class CambiarEstadoProductoUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(PRODUCTOS_REPOSITORY) private readonly productos: ProductosRepository,
    private readonly acceso: AccesoPuestos,
    private readonly auditoria: AuditoriaCatalogo,
    private readonly vistas: VistasCatalogo,
  ) {}

  async ejecutar(
    puestoId: string,
    productoId: string,
    estado: EstadoProducto,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaProducto> {
    const producto = await this.transacciones.ejecutar(async (tx): Promise<Producto> => {
      const puesto = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
      exigirPuestoActivo(puesto);
      const actual = await this.productos.bloquearEnPuesto(productoId, puestoId, tx);
      if (!actual) throw productoNoEncontrado();
      if (actual.estado === estado) return actual;

      const nuevo = await this.productos.cambiarEstado(productoId, estado, comerciante.id, tx);
      await this.auditoria.registrar(
        {
          accion: estado === 'ACTIVO' ? 'PRODUCTO_ACTIVADO' : 'PRODUCTO_DESACTIVADO',
          entidad: 'PRODUCTO',
          entidadId: productoId,
          detalles: { puestoId },
        },
        comerciante,
        ctx,
        tx,
      );
      return nuevo;
    });
    return this.vistas.producto(producto);
  }
}

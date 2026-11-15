import { Inject, Injectable } from '@nestjs/common';
import type { AjusteStockInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { TRANSACCIONES, type Transacciones } from '../../../../database/transaction.js';
import { AccesoPuestos } from '../../../market/application/acceso-puestos.service.js';
import { aCantidad, aMilesimas, validarStockPorModo } from '../../domain/producto.js';
import type { Producto } from '../../domain/tipos.js';
import { AuditoriaCatalogo, type Actor } from '../auditar.js';
import { PRODUCTOS_REPOSITORY, type ProductosRepository } from '../ports/productos.repository.js';
import { productoNoEncontrado } from '../productos/productos.use-cases.js';
import { exigirPuestoActivo } from '../puesto-operable.js';
import { VistasCatalogo, type VistaProducto } from '../vistas.js';

/**
 * Ajuste manual del stock con motivo (FR-012, FR-013). El stock vive en el producto; esta spec NO lo
 * descuenta por pedidos (FR-014: RB-02 y RB-03 son de las specs 005 y 006).
 *
 * Con el puesto propio y el producto bloqueados (`FOR UPDATE`), dos ajustes simultáneos se serializan y
 * cada uno audita el valor anterior real: el `anterior` del segundo es el `nuevo` del primero (SC-010).
 * Pedir el valor que ya tiene responde 200 sin cambios ni auditoría.
 */
@Injectable()
export class AjustarStockUseCase {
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
    datos: AjusteStockInput,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaProducto> {
    const producto = await this.transacciones.ejecutar(async (tx): Promise<Producto> => {
      const puesto = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
      exigirPuestoActivo(puesto);
      const actual = await this.productos.bloquearEnPuesto(productoId, puestoId, tx);
      if (!actual) throw productoNoEncontrado();

      const nuevoStock = aMilesimas(datos.stock);
      validarStockPorModo(actual.modoVenta, nuevoStock);
      if (nuevoStock === actual.stockMilesimas) return actual;

      const nuevo = await this.productos.fijarStock(productoId, nuevoStock, comerciante.id, tx);
      await this.auditoria.registrar(
        {
          accion: 'STOCK_AJUSTADO',
          entidad: 'PRODUCTO',
          entidadId: productoId,
          detalles: {
            puestoId,
            anterior: aCantidad(actual.stockMilesimas),
            nuevo: aCantidad(nuevo.stockMilesimas),
            motivo: datos.reason,
          },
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

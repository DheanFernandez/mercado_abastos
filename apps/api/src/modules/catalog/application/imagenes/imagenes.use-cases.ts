import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type ConfirmarImagenInput,
  type PermisoSubida,
  type PermisoSubidaInput,
} from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import {
  ALMACEN_IMAGENES,
  type AlmacenImagenes,
} from '../../../../common/storage/almacen-imagenes.port.js';
import { objetoValido } from '../../../../common/storage/objeto-imagen.js';
import { rutaImagenProducto, validarRutaProducto } from '../../../../common/storage/ruta-imagen.js';
import { TRANSACCIONES, type Transacciones } from '../../../../database/transaction.js';
import { AccesoPuestos } from '../../../market/application/acceso-puestos.service.js';
import { esPrimeraImagen, nuevaPrincipalTrasQuitar, posicionLibre } from '../../domain/imagenes.js';
import type { ImagenProducto, Producto } from '../../domain/tipos.js';
import { AuditoriaCatalogo, type Actor } from '../auditar.js';
import { IMAGENES_REPOSITORY, type ImagenesRepository } from '../ports/imagenes.repository.js';
import { PRODUCTOS_REPOSITORY, type ProductosRepository } from '../ports/productos.repository.js';
import { productoNoEncontrado } from '../productos/productos.use-cases.js';
import { exigirPuestoActivo } from '../puesto-operable.js';
import { VistasCatalogo, type ImagenConUrl, type VistaProducto } from '../vistas.js';

// Imágenes de los productos de un puesto (H3, FR-015 a FR-018). Todas obtienen el puesto con
// AccesoPuestos (RB-01) y exigen el puesto ACTIVO (FR-010). Las escrituras bloquean el producto, de modo
// que confirmaciones simultáneas no superan las 3 imágenes (SC-005).

const limiteAlcanzado = () =>
  new ErrorDominio(
    'OPERACION_NO_PERMITIDA',
    'El producto ya tiene 3 imágenes: quita una antes de subir otra.',
    { regla: 'LIMITE_IMAGENES' },
  );

const rutaInvalida = (mensaje: string) =>
  new ErrorDominio('VALIDACION', 'Revisa los datos ingresados.', {
    campos: [{ campo: 'path', mensaje }],
  });

/** Emite la URL firmada de subida si el producto es del puesto propio y aún tiene hueco (FR-015). */
@Injectable()
export class PermisoSubidaImagenProductoUseCase {
  constructor(
    @Inject(PRODUCTOS_REPOSITORY) private readonly productos: ProductosRepository,
    @Inject(IMAGENES_REPOSITORY) private readonly imagenes: ImagenesRepository,
    @Inject(ALMACEN_IMAGENES) private readonly almacen: AlmacenImagenes,
    private readonly acceso: AccesoPuestos,
  ) {}

  async ejecutar(
    puestoId: string,
    productoId: string,
    datos: PermisoSubidaInput,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<PermisoSubida> {
    const puesto = await this.acceso.exigirPropio(puestoId, comerciante, ctx);
    exigirPuestoActivo(puesto);
    const producto = await this.productos.buscarEnPuesto(productoId, puestoId);
    if (!producto) throw productoNoEncontrado();
    const actuales = await this.imagenes.listarDeProductos([productoId]);
    if (posicionLibre(actuales.map((i) => i.posicion)) === null) throw limiteAlcanzado();

    const ruta = rutaImagenProducto(puestoId, productoId, datos.contentType);
    const permiso = await this.almacen.firmarSubida(ruta, {
      tipo: datos.contentType,
      tamanoBytes: datos.sizeBytes,
    });
    return {
      uploadUrl: permiso.uploadUrl,
      token: permiso.token,
      path: permiso.path,
      expiresAt: permiso.expiraEn.toISOString(),
    };
  }
}

export interface ResultadoConfirmacion {
  imagen: ImagenConUrl;
  /** `false` si la ruta ya estaba registrada (confirmar dos veces no duplica). */
  creada: boolean;
}

/**
 * Registra la imagen ya subida (FR-016). Antes de registrar comprueba que la ruta es exactamente la que
 * la API habría generado para ESTE puesto y ESTE producto y que el objeto existe con tipo y tamaño
 * válidos; un objeto inválido se borra del almacenamiento. Repetir la misma ruta devuelve la existente.
 */
@Injectable()
export class ConfirmarImagenProductoUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(PRODUCTOS_REPOSITORY) private readonly productos: ProductosRepository,
    @Inject(IMAGENES_REPOSITORY) private readonly imagenes: ImagenesRepository,
    @Inject(ALMACEN_IMAGENES) private readonly almacen: AlmacenImagenes,
    private readonly acceso: AccesoPuestos,
    private readonly auditoria: AuditoriaCatalogo,
    private readonly vistas: VistasCatalogo,
  ) {}

  async ejecutar(
    puestoId: string,
    productoId: string,
    datos: ConfirmarImagenInput,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<ResultadoConfirmacion> {
    const resultado = await this.transacciones.ejecutar(
      async (tx): Promise<{ imagen: ImagenProducto; creada: boolean }> => {
        const puesto = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
        exigirPuestoActivo(puesto);
        const producto = await this.productos.bloquearEnPuesto(productoId, puestoId, tx);
        if (!producto) throw productoNoEncontrado();

        const ruta = validarRutaProducto(datos.path, puestoId, productoId);
        if (!ruta) throw rutaInvalida('La ruta no corresponde a una imagen de este producto.');

        const existente = await this.imagenes.buscarPorRuta(datos.path, tx);
        if (existente) return { imagen: existente, creada: false };

        const actuales = await this.imagenes.listarDeProductos([productoId], tx);
        const posicion = posicionLibre(actuales.map((i) => i.posicion));
        if (posicion === null) throw limiteAlcanzado();

        const objeto = await this.almacen.info(datos.path);
        if (!objeto)
          throw rutaInvalida('No se encontró el archivo subido: sube la imagen primero.');
        if (!objetoValido(objeto, ruta.extension)) {
          await this.almacen.borrar(datos.path).catch(() => undefined);
          throw rutaInvalida('El archivo subido no es una imagen JPG, PNG o WebP de hasta 2 MB.');
        }

        const imagen = await this.imagenes.insertar(
          {
            productoId,
            ruta: datos.path,
            posicion,
            principal: esPrimeraImagen(actuales.length),
          },
          tx,
        );
        await this.auditoria.registrar(
          {
            accion: 'IMAGEN_SUBIDA',
            entidad: 'PRODUCTO',
            entidadId: productoId,
            detalles: { puestoId, productoId, ruta: datos.path },
          },
          comerciante,
          ctx,
          tx,
        );
        return { imagen, creada: true };
      },
    );
    return {
      creada: resultado.creada,
      imagen: { ...resultado.imagen, url: this.almacen.urlPublica(resultado.imagen.ruta) },
    };
  }
}

/** Designa otra imagen como principal: siempre hay exactamente una (FR-017). */
@Injectable()
export class MarcarImagenPrincipalUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(PRODUCTOS_REPOSITORY) private readonly productos: ProductosRepository,
    @Inject(IMAGENES_REPOSITORY) private readonly imagenes: ImagenesRepository,
    private readonly acceso: AccesoPuestos,
    private readonly auditoria: AuditoriaCatalogo,
    private readonly vistas: VistasCatalogo,
  ) {}

  async ejecutar(
    puestoId: string,
    productoId: string,
    imagenId: string,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaProducto> {
    const producto = await this.transacciones.ejecutar(async (tx): Promise<Producto> => {
      const puesto = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
      exigirPuestoActivo(puesto);
      const actual = await this.productos.bloquearEnPuesto(productoId, puestoId, tx);
      if (!actual) throw productoNoEncontrado();
      const imagen = await this.imagenes.buscarEnProducto(imagenId, productoId, tx);
      if (!imagen) throw imagenNoEncontrada();
      if (imagen.principal) return actual;

      const todas = await this.imagenes.listarDeProductos([productoId], tx);
      const anterior = todas.find((i) => i.principal);
      await this.imagenes.marcarPrincipal(productoId, imagenId, tx);
      await this.auditoria.registrar(
        {
          accion: 'PRODUCTO_ACTUALIZADO',
          entidad: 'PRODUCTO',
          entidadId: productoId,
          detalles: {
            puestoId,
            cambios: { imagenPrincipal: { antes: anterior?.id ?? null, despues: imagenId } },
          },
        },
        comerciante,
        ctx,
        tx,
      );
      return actual;
    });
    return this.vistas.producto(producto);
  }
}

const imagenNoEncontrada = () =>
  new ErrorDominio('NO_ENCONTRADO', 'No existe esa imagen en este producto.');

/**
 * Desasocia la imagen y borra su objeto del almacenamiento (FR-018). Si era la principal, pasa a serlo la
 * de menor posición. Un fallo al borrar el objeto no impide la desasociación: queda en el registro.
 */
@Injectable()
export class QuitarImagenProductoUseCase {
  private readonly logger = new Logger(QuitarImagenProductoUseCase.name);

  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(PRODUCTOS_REPOSITORY) private readonly productos: ProductosRepository,
    @Inject(IMAGENES_REPOSITORY) private readonly imagenes: ImagenesRepository,
    @Inject(ALMACEN_IMAGENES) private readonly almacen: AlmacenImagenes,
    private readonly acceso: AccesoPuestos,
    private readonly auditoria: AuditoriaCatalogo,
    private readonly vistas: VistasCatalogo,
  ) {}

  async ejecutar(
    puestoId: string,
    productoId: string,
    imagenId: string,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaProducto> {
    const { producto, ruta } = await this.transacciones.ejecutar(async (tx) => {
      const puesto = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
      exigirPuestoActivo(puesto);
      const actual = await this.productos.bloquearEnPuesto(productoId, puestoId, tx);
      if (!actual) throw productoNoEncontrado();
      const imagen = await this.imagenes.buscarEnProducto(imagenId, productoId, tx);
      if (!imagen) throw imagenNoEncontrada();

      await this.imagenes.eliminar(imagenId, tx);
      if (imagen.principal) {
        const restantes = (await this.imagenes.listarDeProductos([productoId], tx)).filter(
          (i) => i.id !== imagenId,
        );
        const nueva = nuevaPrincipalTrasQuitar(restantes);
        if (nueva) await this.imagenes.marcarPrincipal(productoId, nueva, tx);
      }
      await this.auditoria.registrar(
        {
          accion: 'IMAGEN_QUITADA',
          entidad: 'PRODUCTO',
          entidadId: productoId,
          detalles: { puestoId, productoId, ruta: imagen.ruta },
        },
        comerciante,
        ctx,
        tx,
      );
      return { producto: actual, ruta: imagen.ruta };
    });

    // Tras confirmar la desasociación: un fallo del almacenamiento no revierte nada (FR-018).
    await this.almacen.borrar(ruta).catch((error: unknown) => {
      const mensaje = error instanceof Error ? error.message : String(error);
      this.logger.error(`No se pudo borrar el objeto de una imagen quitada (${ruta}): ${mensaje}`);
    });
    return this.vistas.producto(producto);
  }
}

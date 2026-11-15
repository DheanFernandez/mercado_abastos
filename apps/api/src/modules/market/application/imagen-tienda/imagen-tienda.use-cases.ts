import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfirmarImagenInput, PermisoSubida, PermisoSubidaInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import {
  ALMACEN_IMAGENES,
  type AlmacenImagenes,
} from '../../../../common/storage/almacen-imagenes.port.js';
import { objetoValido } from '../../../../common/storage/objeto-imagen.js';
import { rutaImagenTienda, validarRutaTienda } from '../../../../common/storage/ruta-imagen.js';
import { TRANSACCIONES, type Transacciones } from '../../../../database/transaction.js';
import { verificarEscrituraTienda } from '../../domain/tienda.js';
import type { Puesto } from '../../domain/tipos.js';
import { AccesoPuestos } from '../acceso-puestos.service.js';
import { AuditoriaMercado, type Actor } from '../auditar.js';
import { TIENDAS_REPOSITORY, type TiendasRepository } from '../ports/tiendas.repository.js';
import { DetallePuestos, type VistaPuestoDetalle } from '../puestos/puestos.use-cases.js';

// Imagen de la tienda (spec 003, H3, FR-019): el mismo flujo que la de los productos, con una sola
// imagen por tienda. Reemplazarla o quitarla borra el objeto anterior. Como cualquier edición de la
// tienda, con el puesto SUSPENDIDO es de solo lectura (FR-021 de la 002).

const rutaInvalida = (mensaje: string) =>
  new ErrorDominio('VALIDACION', 'Revisa los datos ingresados.', {
    campos: [{ campo: 'path', mensaje }],
  });

/** Emite la URL firmada de subida de la imagen de la tienda del puesto propio. */
@Injectable()
export class PermisoSubidaImagenTiendaUseCase {
  constructor(
    @Inject(ALMACEN_IMAGENES) private readonly almacen: AlmacenImagenes,
    private readonly acceso: AccesoPuestos,
  ) {}

  async ejecutar(
    puestoId: string,
    datos: PermisoSubidaInput,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<PermisoSubida> {
    const puesto = await this.acceso.exigirPropio(puestoId, comerciante, ctx);
    verificarEscrituraTienda(puesto.estado, 'EDITAR');
    const ruta = rutaImagenTienda(puestoId, datos.contentType);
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

/** Borra un objeto ya desasociado: un fallo del almacenamiento no revierte nada (FR-018). */
async function borrarSinFallar(
  almacen: AlmacenImagenes,
  logger: Logger,
  ruta: string | null,
): Promise<void> {
  if (!ruta) return;
  await almacen.borrar(ruta).catch((error: unknown) => {
    const mensaje = error instanceof Error ? error.message : String(error);
    logger.error(`No se pudo borrar el objeto de una imagen de tienda (${ruta}): ${mensaje}`);
  });
}

/**
 * Registra la imagen de la tienda ya subida: la ruta debe ser exactamente la de la tienda de ESTE puesto
 * y el objeto debe existir con tipo y tamaño válidos. La imagen anterior, si la había, se desasocia, se
 * audita como IMAGEN_QUITADA y se borra su objeto. Confirmar la imagen actual no cambia nada.
 */
@Injectable()
export class ConfirmarImagenTiendaUseCase {
  private readonly logger = new Logger(ConfirmarImagenTiendaUseCase.name);

  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(TIENDAS_REPOSITORY) private readonly tiendas: TiendasRepository,
    @Inject(ALMACEN_IMAGENES) private readonly almacen: AlmacenImagenes,
    private readonly acceso: AccesoPuestos,
    private readonly auditoria: AuditoriaMercado,
    private readonly detalle: DetallePuestos,
  ) {}

  async ejecutar(
    puestoId: string,
    datos: ConfirmarImagenInput,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaPuestoDetalle> {
    const { puesto, anterior } = await this.transacciones.ejecutar(
      async (tx): Promise<{ puesto: Puesto; anterior: string | null }> => {
        const propio = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
        verificarEscrituraTienda(propio.estado, 'EDITAR');

        const ruta = validarRutaTienda(datos.path, puestoId);
        if (!ruta) throw rutaInvalida('La ruta no corresponde a la imagen de esta tienda.');

        const actual = await this.tiendas.buscarPorPuesto(puestoId, tx);
        if (actual!.imagen === datos.path) return { puesto: propio, anterior: null };

        const objeto = await this.almacen.info(datos.path);
        if (!objeto)
          throw rutaInvalida('No se encontró el archivo subido: sube la imagen primero.');
        if (!objetoValido(objeto, ruta.extension)) {
          await this.almacen.borrar(datos.path).catch(() => undefined);
          throw rutaInvalida('El archivo subido no es una imagen JPG, PNG o WebP de hasta 2 MB.');
        }

        await this.tiendas.fijarImagen(puestoId, datos.path, comerciante.id, tx);
        if (actual!.imagen) {
          await this.auditoria.registrar(
            {
              accion: 'IMAGEN_QUITADA',
              entidad: 'TIENDA',
              entidadId: puestoId,
              detalles: { puestoId, ruta: actual!.imagen },
            },
            comerciante,
            ctx,
            tx,
          );
        }
        await this.auditoria.registrar(
          {
            accion: 'IMAGEN_SUBIDA',
            entidad: 'TIENDA',
            entidadId: puestoId,
            detalles: { puestoId, ruta: datos.path },
          },
          comerciante,
          ctx,
          tx,
        );
        return { puesto: propio, anterior: actual!.imagen };
      },
    );
    await borrarSinFallar(this.almacen, this.logger, anterior);
    return this.detalle.de(puesto);
  }
}

/** Quita la imagen de la tienda y borra su objeto. Sin imagen no cambia nada (200). */
@Injectable()
export class QuitarImagenTiendaUseCase {
  private readonly logger = new Logger(QuitarImagenTiendaUseCase.name);

  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(TIENDAS_REPOSITORY) private readonly tiendas: TiendasRepository,
    @Inject(ALMACEN_IMAGENES) private readonly almacen: AlmacenImagenes,
    private readonly acceso: AccesoPuestos,
    private readonly auditoria: AuditoriaMercado,
    private readonly detalle: DetallePuestos,
  ) {}

  async ejecutar(
    puestoId: string,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaPuestoDetalle> {
    const { puesto, quitada } = await this.transacciones.ejecutar(
      async (tx): Promise<{ puesto: Puesto; quitada: string | null }> => {
        const propio = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
        verificarEscrituraTienda(propio.estado, 'EDITAR');
        const actual = await this.tiendas.buscarPorPuesto(puestoId, tx);
        if (!actual!.imagen) return { puesto: propio, quitada: null };

        await this.tiendas.fijarImagen(puestoId, null, comerciante.id, tx);
        await this.auditoria.registrar(
          {
            accion: 'IMAGEN_QUITADA',
            entidad: 'TIENDA',
            entidadId: puestoId,
            detalles: { puestoId, ruta: actual!.imagen },
          },
          comerciante,
          ctx,
          tx,
        );
        return { puesto: propio, quitada: actual!.imagen };
      },
    );
    await borrarSinFallar(this.almacen, this.logger, quitada);
    return this.detalle.de(puesto);
  }
}

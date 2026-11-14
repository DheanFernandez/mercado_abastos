import { Inject, Injectable } from '@nestjs/common';
import type { AperturaTiendaInput, TiendaInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { TRANSACCIONES, type Transacciones } from '../../../../database/transaction.js';
import { validarHorario } from '../../domain/horario.js';
import { normalizarTexto } from '../../domain/normalizacion.js';
import {
  capacidadesTienda,
  diferenciaTienda,
  verificarEscrituraTienda,
} from '../../domain/tienda.js';
import type { Puesto } from '../../domain/tipos.js';
import { AccesoPuestos } from '../acceso-puestos.service.js';
import { AuditoriaMercado, type Actor } from '../auditar.js';
import { TIENDAS_REPOSITORY, type TiendasRepository } from '../ports/tiendas.repository.js';
import { DetallePuestos, type VistaPuestoDetalle } from '../puestos/puestos.use-cases.js';
import { VistasPuestos, type VistaPuesto } from '../vistas.js';

// Casos de uso del comerciante sobre sus puestos y tiendas (H3, FR-019 a FR-025). Todos obtienen el
// puesto a través de AccesoPuestos (RB-01); ninguno usa el repositorio de puestos directamente.

export interface VistaPuestoPropio extends VistaPuestoDetalle {
  puedeEditar: boolean;
  puedeAbrir: boolean;
}

/** Puestos del comerciante en este momento (FR-025): nunca incluye puestos ajenos. */
@Injectable()
export class ListarMisPuestosUseCase {
  constructor(
    private readonly acceso: AccesoPuestos,
    private readonly vistas: VistasPuestos,
  ) {}

  async ejecutar(comerciante: Actor): Promise<VistaPuesto[]> {
    return this.vistas.componer(await this.acceso.listarPropios(comerciante));
  }
}

/** Mi puesto con su tienda y lo que puedo hacer con ella (FR-021, FR-025). */
@Injectable()
export class VerMiPuestoUseCase {
  constructor(
    private readonly acceso: AccesoPuestos,
    private readonly detalle: DetallePuestos,
  ) {}

  async ejecutar(
    puestoId: string,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaPuestoPropio> {
    const puesto = await this.acceso.exigirPropio(puestoId, comerciante, ctx);
    return propio(await this.detalle.de(puesto));
  }
}

function propio(vista: VistaPuestoDetalle): VistaPuestoPropio {
  const { puedeEditar, puedeAbrir } = capacidadesTienda(vista.puesto.estado);
  return { ...vista, puedeEditar, puedeAbrir };
}

/**
 * Editar nombre, descripción y horario (FR-019 a FR-021, FR-023). Bloquea el puesto propio en la
 * transacción (se serializa con la reasignación y el cambio de estado), sustituye la tienda en un único
 * UPDATE y audita solo los campos que cambian.
 */
@Injectable()
export class EditarMiTiendaUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(TIENDAS_REPOSITORY) private readonly tiendas: TiendasRepository,
    private readonly acceso: AccesoPuestos,
    private readonly auditoria: AuditoriaMercado,
    private readonly detalle: DetallePuestos,
  ) {}

  async ejecutar(
    puestoId: string,
    datos: TiendaInput,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaPuestoDetalle> {
    const puesto = await this.transacciones.ejecutar(async (tx): Promise<Puesto> => {
      const propioBloqueado = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
      verificarEscrituraTienda(propioBloqueado.estado, 'EDITAR');
      validarHorario(datos.hours);

      const actual = await this.tiendas.buscarPorPuesto(puestoId, tx);
      const nuevo = {
        nombre: datos.name.trim(),
        descripcion: normalizarTexto(datos.description),
        horario: datos.hours,
      };
      const cambios = diferenciaTienda(actual!, nuevo);
      if (Object.keys(cambios).length === 0) return propioBloqueado;

      await this.tiendas.sustituir(puestoId, nuevo, comerciante.id, tx);
      await this.auditoria.registrar(
        { accion: 'TIENDA_EDITADA', entidad: 'PUESTO', entidadId: puestoId, detalles: { cambios } },
        comerciante,
        ctx,
        tx,
      );
      return propioBloqueado;
    });
    return this.detalle.de(puesto);
  }
}

/**
 * Abrir o cerrar la tienda (FR-021, FR-022). Con el puesto propio bloqueado, la apertura solo se
 * aplica si el puesto está ACTIVO y tiene a este comerciante: así nunca queda abierta una tienda de un
 * puesto inactivo, suspendido o sin comerciante (SC-006). Pedir el estado que ya tiene no cambia nada.
 */
@Injectable()
export class AbrirCerrarMiTiendaUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(TIENDAS_REPOSITORY) private readonly tiendas: TiendasRepository,
    private readonly acceso: AccesoPuestos,
    private readonly auditoria: AuditoriaMercado,
    private readonly detalle: DetallePuestos,
  ) {}

  async ejecutar(
    puestoId: string,
    datos: AperturaTiendaInput,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaPuestoDetalle> {
    const puesto = await this.transacciones.ejecutar(async (tx): Promise<Puesto> => {
      const propioBloqueado = await this.acceso.exigirPropio(puestoId, comerciante, ctx, tx);
      verificarEscrituraTienda(propioBloqueado.estado, datos.isOpen ? 'ABRIR' : 'CERRAR');

      const actual = await this.tiendas.buscarPorPuesto(puestoId, tx);
      if (actual!.abierta === datos.isOpen) return propioBloqueado;

      await this.tiendas.marcarAbierta(puestoId, datos.isOpen, comerciante.id, tx);
      await this.auditoria.registrar(
        {
          accion: datos.isOpen ? 'TIENDA_ABIERTA' : 'TIENDA_CERRADA',
          entidad: 'PUESTO',
          entidadId: puestoId,
          detalles: { causa: 'COMERCIANTE' },
        },
        comerciante,
        ctx,
        tx,
      );
      return propioBloqueado;
    });
    return this.detalle.de(puesto);
  }
}

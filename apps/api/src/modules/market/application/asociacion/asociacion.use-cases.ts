import { Inject, Injectable } from '@nestjs/common';
import type { AsignacionInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type DbTx, type Transacciones } from '../../../../database/transaction.js';
import {
  DirectorioUsuarios,
  type ResumenUsuario,
} from '../../../auth/application/directorio-usuarios.service.js';
import { normalizarTexto } from '../../domain/normalizacion.js';
import { decidirAsignacion } from '../../domain/politica-asociacion.js';
import type { Asociacion, Puesto } from '../../domain/tipos.js';
import { AuditoriaMercado, type Actor } from '../auditar.js';
import {
  ASOCIACIONES_REPOSITORY,
  type AsociacionesRepository,
} from '../ports/asociaciones.repository.js';
import { PUESTOS_REPOSITORY, type PuestosRepository } from '../ports/puestos.repository.js';
import { TIENDAS_REPOSITORY, type TiendasRepository } from '../ports/tiendas.repository.js';
import {
  DetallePuestos,
  TransicionPuesto,
  type VistaPuestoDetalle,
} from '../puestos/puestos.use-cases.js';

export interface EntradaHistorial {
  asociacion: Asociacion;
  comerciante: ResumenUsuario | null;
}

const puestoNoEncontrado = () => new ErrorDominio('NO_ENCONTRADO', 'No existe ese puesto.');

/**
 * Asociar, reasignar o quitar el comerciante de un puesto (FR-011 a FR-015), todo en una transacción:
 *
 * 1. Si hay `merchantId`, bloquea la fila del usuario a través de auth (`FOR UPDATE`, el mismo bloqueo
 *    que el cambio de rol y la suspensión de la 001).
 * 2. Bloquea la fila del puesto (`FOR UPDATE`). Orden fijo usuario → puesto (research R5).
 * 3. Decide en el dominio qué operación es y sus efectos.
 * 4. Aplica los cambios y su auditoría con la misma `tx`: si algo falla, no se aplica nada.
 */
@Injectable()
export class AsignarComercianteUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(DirectorioUsuarios) private readonly directorio: DirectorioUsuarios,
    @Inject(PUESTOS_REPOSITORY) private readonly puestos: PuestosRepository,
    @Inject(TIENDAS_REPOSITORY) private readonly tiendas: TiendasRepository,
    @Inject(ASOCIACIONES_REPOSITORY) private readonly asociaciones: AsociacionesRepository,
    private readonly transicion: TransicionPuesto,
    private readonly auditoria: AuditoriaMercado,
    private readonly detalle: DetallePuestos,
  ) {}

  async ejecutar(
    puestoId: string,
    datos: AsignacionInput,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaPuestoDetalle> {
    const motivo = normalizarTexto(datos.reason);
    const puesto = await this.transacciones.ejecutar(async (tx) => {
      // 1. Usuario (si lo hay), siempre antes que el puesto.
      const usuario = datos.merchantId
        ? await this.directorio.bloquearParaAsociar(datos.merchantId, tx)
        : null;
      if (datos.merchantId && !usuario) {
        throw new ErrorDominio('NO_ENCONTRADO', 'No existe ese usuario.');
      }
      // 2. Puesto.
      const actual = await this.puestos.bloquearParaActualizar(puestoId, tx);
      if (!actual) throw puestoNoEncontrado();
      // 3. Dominio.
      const decision = decidirAsignacion({ puesto: actual, usuario, motivo });

      // 4. Cambios y auditoría.
      switch (decision.tipo) {
        case 'ASOCIAR':
          return this.asociar(actual, usuario!.id, motivo, actor, ctx, tx);
        case 'REASIGNAR':
          return this.reasignar(actual, usuario!.id, motivo!, actor, ctx, tx);
        case 'QUITAR':
          return this.quitar(actual, decision.pasarAInactivo, motivo!, actor, ctx, tx);
      }
    });
    return this.detalle.de(puesto);
  }

  private async asociar(
    puesto: Puesto,
    comercianteId: string,
    motivo: string | null,
    actor: Actor,
    ctx: ContextoPeticion,
    tx: DbTx,
  ): Promise<Puesto> {
    const actualizado = await this.puestos.cambiarComerciante(puesto.id, comercianteId, tx);
    await this.asociaciones.abrir(
      { puestoId: puesto.id, comercianteId, asignadoPor: actor.id, motivo },
      tx,
    );
    await this.auditoria.registrar(
      {
        accion: 'COMERCIANTE_ASOCIADO',
        entidad: 'PUESTO',
        entidadId: puesto.id,
        detalles: { comercianteId },
      },
      actor,
      ctx,
      tx,
    );
    return actualizado;
  }

  /** FR-014: cambia de comerciante y cierra la tienda; el estado del puesto no cambia. */
  private async reasignar(
    puesto: Puesto,
    comercianteId: string,
    motivo: string,
    actor: Actor,
    ctx: ContextoPeticion,
    tx: DbTx,
  ): Promise<Puesto> {
    const anterior = puesto.comercianteId!;
    await this.asociaciones.cerrarVigente(puesto.id, { cerradoPor: actor.id, motivo }, tx);
    await this.asociaciones.abrir(
      { puestoId: puesto.id, comercianteId, asignadoPor: actor.id, motivo },
      tx,
    );
    const actualizado = await this.puestos.cambiarComerciante(puesto.id, comercianteId, tx);
    await this.auditoria.registrar(
      {
        accion: 'COMERCIANTE_REASIGNADO',
        entidad: 'PUESTO',
        entidadId: puesto.id,
        detalles: { comercianteAnteriorId: anterior, comercianteNuevoId: comercianteId, motivo },
      },
      actor,
      ctx,
      tx,
    );
    await this.cerrarTienda(puesto.id, 'REASIGNACION', actor, ctx, tx);
    return actualizado;
  }

  /**
   * FR-014: quita el comerciante y cierra la tienda; si el puesto estaba ACTIVO, primero lo pasa a
   * INACTIVO (el CHECK stalls_activo_con_comerciante no admite un puesto ACTIVO sin comerciante).
   */
  private async quitar(
    puesto: Puesto,
    pasarAInactivo: boolean,
    motivo: string,
    actor: Actor,
    ctx: ContextoPeticion,
    tx: DbTx,
  ): Promise<Puesto> {
    const anterior = puesto.comercianteId!;
    if (pasarAInactivo) {
      // Cambia el estado, guarda el historial, cierra la tienda y audita PUESTO_ESTADO_CAMBIADO y
      // TIENDA_CERRADA con causa DESASOCIACION.
      await this.transicion.aplicar(
        puesto,
        { nuevo: 'INACTIVO', motivo, causa: 'DESASOCIACION' },
        actor,
        ctx,
        tx,
      );
    } else {
      await this.cerrarTienda(puesto.id, 'DESASOCIACION', actor, ctx, tx);
    }
    await this.asociaciones.cerrarVigente(puesto.id, { cerradoPor: actor.id, motivo }, tx);
    const actualizado = await this.puestos.cambiarComerciante(puesto.id, null, tx);
    await this.auditoria.registrar(
      {
        accion: 'COMERCIANTE_DESASOCIADO',
        entidad: 'PUESTO',
        entidadId: puesto.id,
        detalles: { comercianteAnteriorId: anterior, motivo },
      },
      actor,
      ctx,
      tx,
    );
    return actualizado;
  }

  /** Cierra la tienda y audita TIENDA_CERRADA solo si estaba abierta. */
  private async cerrarTienda(
    puestoId: string,
    causa: 'REASIGNACION' | 'DESASOCIACION',
    actor: Actor,
    ctx: ContextoPeticion,
    tx: DbTx,
  ): Promise<void> {
    if (await this.tiendas.cerrar(puestoId, tx)) {
      await this.auditoria.registrar(
        { accion: 'TIENDA_CERRADA', entidad: 'PUESTO', entidadId: puestoId, detalles: { causa } },
        actor,
        ctx,
        tx,
      );
    }
  }
}

/** Historial de asociaciones del puesto, la más reciente primero (FR-017); 404 si no existe. */
@Injectable()
export class HistorialAsociacionesUseCase {
  constructor(
    @Inject(PUESTOS_REPOSITORY) private readonly puestos: PuestosRepository,
    @Inject(ASOCIACIONES_REPOSITORY) private readonly asociaciones: AsociacionesRepository,
    @Inject(DirectorioUsuarios) private readonly directorio: DirectorioUsuarios,
  ) {}

  async ejecutar(puestoId: string): Promise<EntradaHistorial[]> {
    if (!(await this.puestos.buscarPorId(puestoId))) throw puestoNoEncontrado();
    const asociaciones = await this.asociaciones.historial(puestoId);
    const resumenes = await this.directorio.resumenes(asociaciones.map((a) => a.comercianteId));
    return asociaciones.map((asociacion) => ({
      asociacion,
      comerciante: resumenes.get(asociacion.comercianteId) ?? null,
    }));
  }
}

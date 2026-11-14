import { Inject, Injectable } from '@nestjs/common';
import type {
  CambioEstadoPuestoInput,
  EdicionPuestoInput,
  FiltroPlanoInput,
  PuestoInput,
} from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type DbTx, type Transacciones } from '../../../../database/transaction.js';
import { validarTransicion } from '../../domain/estado-puesto.js';
import {
  horarioInicial,
  nombreTiendaInicial,
  normalizarCodigo,
  normalizarNumero,
  normalizarTexto,
} from '../../domain/normalizacion.js';
import type { Puesto, Sector, Tienda } from '../../domain/tipos.js';
import { AuditoriaMercado, type Actor } from '../auditar.js';
import {
  HISTORIAL_ESTADO_PUESTO_REPOSITORY,
  type HistorialEstadoPuestoRepository,
} from '../ports/historial-estado-puesto.repository.js';
import { PUESTOS_REPOSITORY, type PuestosRepository } from '../ports/puestos.repository.js';
import { SECTORES_REPOSITORY, type SectoresRepository } from '../ports/sectores.repository.js';
import { TIENDAS_REPOSITORY, type TiendasRepository } from '../ports/tiendas.repository.js';
import { VistasPuestos, type VistaPuesto } from '../vistas.js';

export type VistaPuestoDetalle = VistaPuesto<Tienda>;

export interface SectorDelPlano {
  sector: Pick<Sector, 'id' | 'nombre'>;
  puestos: VistaPuesto[];
}

const puestoNoEncontrado = () => new ErrorDominio('NO_ENCONTRADO', 'No existe ese puesto.');
const sectorNoEncontrado = () => new ErrorDominio('NO_ENCONTRADO', 'No existe ese sector.');

/** Lectura del detalle (puesto + sector + tienda + comerciante), común a varios casos de uso. */
@Injectable()
export class DetallePuestos {
  constructor(
    @Inject(PUESTOS_REPOSITORY) private readonly puestos: PuestosRepository,
    @Inject(SECTORES_REPOSITORY) private readonly sectores: SectoresRepository,
    @Inject(TIENDAS_REPOSITORY) private readonly tiendas: TiendasRepository,
    private readonly vistas: VistasPuestos,
  ) {}

  /** Detalle de un puesto ya leído (los puestos no se borran, FR-008). */
  async de(puesto: Puesto): Promise<VistaPuestoDetalle> {
    const [sector, tienda] = await Promise.all([
      this.sectores.buscarPorId(puesto.sectorId),
      this.tiendas.buscarPorPuesto(puesto.id),
    ]);
    if (!sector || !tienda) throw puestoNoEncontrado();
    return this.vistas.componerUna({ puesto, sectorNombre: sector.nombre, tienda });
  }

  async porId(id: string): Promise<VistaPuestoDetalle> {
    const puesto = await this.puestos.buscarPorId(id);
    if (!puesto) throw puestoNoEncontrado();
    return this.de(puesto);
  }
}

/**
 * Aplica una transición de estado sobre un puesto ya bloqueado, dentro de la transacción del llamador.
 * La reutiliza la desasociación (ACTIVO → INACTIVO con `causa: DESASOCIACION`, fase 4).
 */
@Injectable()
export class TransicionPuesto {
  constructor(
    @Inject(PUESTOS_REPOSITORY) private readonly puestos: PuestosRepository,
    @Inject(TIENDAS_REPOSITORY) private readonly tiendas: TiendasRepository,
    @Inject(HISTORIAL_ESTADO_PUESTO_REPOSITORY)
    private readonly historial: HistorialEstadoPuestoRepository,
    private readonly auditoria: AuditoriaMercado,
  ) {}

  async aplicar(
    actual: Puesto,
    cambio: { nuevo: Puesto['estado']; motivo: string | null; causa: 'ADMIN' | 'DESASOCIACION' },
    actor: Actor,
    ctx: ContextoPeticion,
    tx: DbTx,
  ): Promise<Puesto> {
    const { cerrarTienda } = validarTransicion({
      actual: actual.estado,
      nuevo: cambio.nuevo,
      tieneComerciante: actual.comercianteId !== null,
      motivo: cambio.motivo,
    });
    const actualizado = await this.puestos.cambiarEstado(actual.id, cambio.nuevo, tx);
    await this.historial.registrar(
      {
        puestoId: actual.id,
        de: actual.estado,
        a: cambio.nuevo,
        motivo: cambio.motivo,
        causa: cambio.causa,
        adminId: actor.id,
      },
      tx,
    );
    await this.auditoria.registrar(
      {
        accion: 'PUESTO_ESTADO_CAMBIADO',
        entidad: 'PUESTO',
        entidadId: actual.id,
        detalles: {
          estadoAnterior: actual.estado,
          estadoNuevo: cambio.nuevo,
          ...(cambio.motivo !== null && { motivo: cambio.motivo }),
          causa: cambio.causa,
        },
      },
      actor,
      ctx,
      tx,
    );
    if (cerrarTienda && (await this.tiendas.cerrar(actual.id, tx))) {
      await this.auditoria.registrar(
        {
          accion: 'TIENDA_CERRADA',
          entidad: 'PUESTO',
          entidadId: actual.id,
          detalles: {
            causa:
              cambio.causa === 'DESASOCIACION'
                ? 'DESASOCIACION'
                : cambio.nuevo === 'SUSPENDIDO'
                  ? 'PUESTO_SUSPENDIDO'
                  : 'PUESTO_INACTIVO',
          },
        },
        actor,
        ctx,
        tx,
      );
    }
    return actualizado;
  }
}

/**
 * Alta de puesto INACTIVO sin comerciante, con su tienda cerrada "Puesto <código>" (FR-003, FR-005,
 * FR-018). Bloquea el sector para serializarse con su borrado (FR-002).
 */
@Injectable()
export class CrearPuestoUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(SECTORES_REPOSITORY) private readonly sectores: SectoresRepository,
    @Inject(PUESTOS_REPOSITORY) private readonly puestos: PuestosRepository,
    @Inject(TIENDAS_REPOSITORY) private readonly tiendas: TiendasRepository,
    private readonly auditoria: AuditoriaMercado,
    private readonly detalle: DetallePuestos,
  ) {}

  async ejecutar(
    datos: PuestoInput,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaPuestoDetalle> {
    const puesto = await this.transacciones.ejecutar(async (tx) => {
      if (!(await this.sectores.bloquearParaActualizar(datos.sectorId, tx))) {
        throw sectorNoEncontrado();
      }
      const nuevo = await this.puestos.insertar(
        {
          codigo: normalizarCodigo(datos.code),
          sectorId: datos.sectorId,
          numero: normalizarNumero(datos.number),
        },
        tx,
      );
      await this.tiendas.insertarInicial(
        {
          puestoId: nuevo.id,
          nombre: nombreTiendaInicial(nuevo.codigo),
          horario: horarioInicial(),
        },
        tx,
      );
      await this.auditoria.registrar(
        {
          accion: 'PUESTO_CREADO',
          entidad: 'PUESTO',
          entidadId: nuevo.id,
          detalles: { codigo: nuevo.codigo, sectorId: nuevo.sectorId, numero: nuevo.numero },
        },
        actor,
        ctx,
        tx,
      );
      return nuevo;
    });
    return this.detalle.de(puesto);
  }
}

/** Detalle de cualquier puesto para el admin (FR-024); 404 si no existe. */
@Injectable()
export class VerPuestoUseCase {
  constructor(private readonly detalle: DetallePuestos) {}

  ejecutar(id: string): Promise<VistaPuestoDetalle> {
    return this.detalle.porId(id);
  }
}

/** Mover de sector o cambiar el número; el código no cambia (FR-004). */
@Injectable()
export class EditarPuestoUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(SECTORES_REPOSITORY) private readonly sectores: SectoresRepository,
    @Inject(PUESTOS_REPOSITORY) private readonly puestos: PuestosRepository,
    private readonly auditoria: AuditoriaMercado,
    private readonly detalle: DetallePuestos,
  ) {}

  async ejecutar(
    id: string,
    datos: EdicionPuestoInput,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaPuestoDetalle> {
    const puesto = await this.transacciones.ejecutar(async (tx) => {
      const actual = await this.puestos.bloquearParaActualizar(id, tx);
      if (!actual) throw puestoNoEncontrado();

      const campos: Partial<Pick<Puesto, 'sectorId' | 'numero'>> = {};
      const cambios: Record<string, { antes: string; despues: string }> = {};
      if (datos.sectorId !== undefined && datos.sectorId !== actual.sectorId) {
        if (!(await this.sectores.bloquearParaActualizar(datos.sectorId, tx))) {
          throw sectorNoEncontrado();
        }
        campos.sectorId = datos.sectorId;
        cambios.sectorId = { antes: actual.sectorId, despues: datos.sectorId };
      }
      if (datos.number !== undefined) {
        const numero = normalizarNumero(datos.number);
        if (numero !== actual.numero) {
          campos.numero = numero;
          cambios.number = { antes: actual.numero, despues: numero };
        }
      }
      if (Object.keys(cambios).length === 0) return actual;

      const editado = await this.puestos.actualizarUbicacion(id, campos, tx);
      await this.auditoria.registrar(
        { accion: 'PUESTO_EDITADO', entidad: 'PUESTO', entidadId: id, detalles: { cambios } },
        actor,
        ctx,
        tx,
      );
      return editado;
    });
    return this.detalle.de(puesto);
  }
}

/**
 * Cambio de estado del puesto (FR-005 a FR-007): bloquea el puesto, valida la transición en el dominio
 * y, en la misma transacción, guarda el estado, su historial, cierra la tienda si corresponde y audita
 * PUESTO_ESTADO_CAMBIADO (y TIENDA_CERRADA si estaba abierta). Si algo falla, no se aplica nada.
 */
@Injectable()
export class CambiarEstadoPuestoUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(PUESTOS_REPOSITORY) private readonly puestos: PuestosRepository,
    private readonly transicion: TransicionPuesto,
    private readonly detalle: DetallePuestos,
  ) {}

  async ejecutar(
    id: string,
    datos: CambioEstadoPuestoInput,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<VistaPuestoDetalle> {
    const puesto = await this.transacciones.ejecutar(async (tx) => {
      const actual = await this.puestos.bloquearParaActualizar(id, tx);
      if (!actual) throw puestoNoEncontrado();
      return this.transicion.aplicar(
        actual,
        { nuevo: datos.status, motivo: normalizarTexto(datos.reason), causa: 'ADMIN' },
        actor,
        ctx,
        tx,
      );
    });
    return this.detalle.de(puesto);
  }
}

/**
 * Plano digital (FR-009, FR-010): sectores por nombre y sus puestos por número. Sin filtro de estado,
 * los sectores vacíos aparecen con la lista vacía; con filtro de estado, solo los que tienen puestos.
 */
@Injectable()
export class VerPlanoUseCase {
  constructor(
    @Inject(SECTORES_REPOSITORY) private readonly sectores: SectoresRepository,
    @Inject(PUESTOS_REPOSITORY) private readonly puestos: PuestosRepository,
    private readonly vistas: VistasPuestos,
  ) {}

  async ejecutar(filtro: FiltroPlanoInput): Promise<SectorDelPlano[]> {
    const [sectores, filas] = await Promise.all([
      this.sectores.listar(),
      this.puestos.listarPlano({ sectorId: filtro.sectorId, estado: filtro.status }),
    ]);
    const vistas = await this.vistas.componer(filas);
    const porSector = new Map<string, VistaPuesto[]>();
    for (const vista of vistas) {
      const lista = porSector.get(vista.puesto.sectorId) ?? [];
      lista.push(vista);
      porSector.set(vista.puesto.sectorId, lista);
    }
    return sectores
      .filter((s) => (filtro.sectorId ? s.id === filtro.sectorId : true))
      .map((s) => ({ sector: { id: s.id, nombre: s.nombre }, puestos: porSector.get(s.id) ?? [] }))
      .filter((s) => (filtro.status ? s.puestos.length > 0 : true));
  }
}

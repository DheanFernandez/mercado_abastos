import { Inject, Injectable } from '@nestjs/common';
import type { EdicionSectorInput, SectorInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type Transacciones } from '../../../../database/transaction.js';
import { normalizarTexto } from '../../domain/normalizacion.js';
import type { Sector } from '../../domain/tipos.js';
import { AuditoriaMercado, type Actor } from '../auditar.js';
import {
  SECTORES_REPOSITORY,
  type SectorConConteo,
  type SectoresRepository,
} from '../ports/sectores.repository.js';

const noEncontrado = () => new ErrorDominio('NO_ENCONTRADO', 'No existe ese sector.');

/** Alta de sector (FR-001). Sector y SECTOR_CREADO se confirman juntos (FR-030). */
@Injectable()
export class CrearSectorUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(SECTORES_REPOSITORY) private readonly sectores: SectoresRepository,
    private readonly auditoria: AuditoriaMercado,
  ) {}

  ejecutar(datos: SectorInput, actor: Actor, ctx: ContextoPeticion): Promise<SectorConConteo> {
    return this.transacciones.ejecutar(async (tx) => {
      const sector = await this.sectores.insertar(
        { nombre: datos.name.trim(), descripcion: normalizarTexto(datos.description) },
        tx,
      );
      await this.auditoria.registrar(
        {
          accion: 'SECTOR_CREADO',
          entidad: 'SECTOR',
          entidadId: sector.id,
          detalles: { nombre: sector.nombre },
        },
        actor,
        ctx,
        tx,
      );
      return { ...sector, puestos: 0 };
    });
  }
}

/** Lista de sectores por nombre con su número de puestos (FR-001). */
@Injectable()
export class ListarSectoresUseCase {
  constructor(@Inject(SECTORES_REPOSITORY) private readonly sectores: SectoresRepository) {}

  ejecutar(): Promise<SectorConConteo[]> {
    return this.sectores.listar();
  }
}

/** Renombrar o cambiar la descripción (FR-001). Sin cambios reales no escribe ni audita. */
@Injectable()
export class EditarSectorUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(SECTORES_REPOSITORY) private readonly sectores: SectoresRepository,
    private readonly auditoria: AuditoriaMercado,
  ) {}

  async ejecutar(
    id: string,
    datos: EdicionSectorInput,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<SectorConConteo> {
    await this.transacciones.ejecutar(async (tx) => {
      const actual = await this.sectores.bloquearParaActualizar(id, tx);
      if (!actual) throw noEncontrado();

      const cambios: Record<string, { antes: string | null; despues: string | null }> = {};
      const campos: Partial<Pick<Sector, 'nombre' | 'descripcion'>> = {};
      if (datos.name !== undefined && datos.name.trim() !== actual.nombre) {
        campos.nombre = datos.name.trim();
        cambios.name = { antes: actual.nombre, despues: campos.nombre };
      }
      if (datos.description !== undefined) {
        const descripcion = normalizarTexto(datos.description);
        if (descripcion !== actual.descripcion) {
          campos.descripcion = descripcion;
          cambios.description = { antes: actual.descripcion, despues: descripcion };
        }
      }
      if (Object.keys(cambios).length === 0) return;

      await this.sectores.actualizar(id, campos, tx);
      await this.auditoria.registrar(
        { accion: 'SECTOR_EDITADO', entidad: 'SECTOR', entidadId: id, detalles: { cambios } },
        actor,
        ctx,
        tx,
      );
    });
    const sector = (await this.sectores.listar()).find((s) => s.id === id);
    if (!sector) throw noEncontrado();
    return sector;
  }
}

/** Eliminar un sector vacío (FR-002). El bloqueo de la fila lo serializa con el alta de puestos. */
@Injectable()
export class EliminarSectorUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(SECTORES_REPOSITORY) private readonly sectores: SectoresRepository,
    private readonly auditoria: AuditoriaMercado,
  ) {}

  ejecutar(id: string, actor: Actor, ctx: ContextoPeticion): Promise<void> {
    return this.transacciones.ejecutar(async (tx) => {
      const sector = await this.sectores.bloquearParaActualizar(id, tx);
      if (!sector) throw noEncontrado();
      if (await this.sectores.tienePuestos(id, tx)) {
        throw new ErrorDominio(
          'OPERACION_NO_PERMITIDA',
          'No se puede eliminar un sector que tiene puestos. Mueve o retira antes sus puestos.',
          { regla: 'SECTOR_CON_PUESTOS' },
        );
      }
      await this.sectores.eliminar(id, tx);
      await this.auditoria.registrar(
        {
          accion: 'SECTOR_ELIMINADO',
          entidad: 'SECTOR',
          entidadId: id,
          detalles: { nombre: sector.nombre },
        },
        actor,
        ctx,
        tx,
      );
    });
  }
}

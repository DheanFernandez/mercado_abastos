import { Inject, Injectable } from '@nestjs/common';
import type { MotivoCerrada } from '@mercado/shared';
import {
  DirectorioUsuarios,
  type ResumenUsuario,
} from '../../auth/application/directorio-usuarios.service.js';
import { motivoCerrada } from '../domain/tienda.js';
import type { FilaPlano, Puesto, Tienda } from '../domain/tipos.js';

/** Estado de apertura derivado de una tienda (FR-022, research R6): nunca se guarda. */
export interface AperturaEfectiva {
  abiertaEfectiva: boolean;
  motivoCerrada: MotivoCerrada | null;
}

/** Puesto listo para presentar: con su sector, su tienda (resumida o completa) y su comerciante. */
export interface VistaPuesto<
  T extends Pick<Tienda, 'nombre' | 'abierta'> = Pick<Tienda, 'nombre' | 'abierta'>,
> {
  puesto: Puesto;
  sectorNombre: string;
  tienda: T;
  comerciante: ResumenUsuario | null;
  apertura: AperturaEfectiva;
}

/**
 * Compone las vistas de los puestos con los datos de sus comerciantes, pedidos a auth en una sola
 * consulta por lote (research R2 y R6, SC-008).
 */
@Injectable()
export class VistasPuestos {
  constructor(@Inject(DirectorioUsuarios) private readonly directorio: DirectorioUsuarios) {}

  async componer<T extends Pick<Tienda, 'nombre' | 'abierta'>>(
    filas: readonly (Omit<FilaPlano, 'tienda'> & { tienda: T })[],
  ): Promise<VistaPuesto<T>[]> {
    const ids = filas.flatMap((f) => (f.puesto.comercianteId ? [f.puesto.comercianteId] : []));
    const resumenes = await this.directorio.resumenes(ids);
    return filas.map((fila) => {
      const comerciante = fila.puesto.comercianteId
        ? (resumenes.get(fila.puesto.comercianteId) ?? null)
        : null;
      const motivo = motivoCerrada({
        marcadaAbierta: fila.tienda.abierta,
        estadoPuesto: fila.puesto.estado,
        tieneComerciante: fila.puesto.comercianteId !== null,
        estadoCuenta: comerciante?.estado ?? null,
      });
      return {
        puesto: fila.puesto,
        sectorNombre: fila.sectorNombre,
        tienda: fila.tienda,
        comerciante,
        apertura: { abiertaEfectiva: motivo === null, motivoCerrada: motivo },
      };
    });
  }

  async componerUna<T extends Pick<Tienda, 'nombre' | 'abierta'>>(
    fila: Omit<FilaPlano, 'tienda'> & { tienda: T },
  ): Promise<VistaPuesto<T>> {
    const [vista] = await this.componer([fila]);
    return vista!;
  }
}

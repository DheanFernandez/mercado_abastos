import { Inject, Injectable } from '@nestjs/common';
import type { DbTx } from '../../../database/transaction.js';
import type {
  DatosCambioRol,
  ReglaIncumplida,
} from '../../auth/application/registro-restricciones-rol.js';
import {
  ASOCIACIONES_REPOSITORY,
  type AsociacionesRepository,
} from './ports/asociaciones.repository.js';

/** Nombre con el que market se registra en `RegistroRestriccionesRol` de auth. */
export const RESTRICCION_COMERCIANTE_CON_PUESTOS = 'market:comerciante-con-puestos';

/**
 * FR-016: un comerciante con puestos asociados no puede cambiar de rol. Se ejecuta dentro de la
 * transacción del cambio de rol, con la fila del usuario ya bloqueada; como la asociación bloquea esa
 * misma fila (DirectorioUsuarios.bloquearParaAsociar), las dos operaciones se serializan (research R5).
 */
@Injectable()
export class RestriccionRolComerciante {
  constructor(
    @Inject(ASOCIACIONES_REPOSITORY) private readonly asociaciones: AsociacionesRepository,
  ) {}

  async comprobar(datos: DatosCambioRol, tx: DbTx): Promise<ReglaIncumplida | null> {
    if (datos.rolActual !== 'COMERCIANTE') return null;
    const puestos = await this.asociaciones.contarVigentesDeComerciante(datos.usuarioId, tx);
    if (puestos === 0) return null;
    return {
      regla: 'COMERCIANTE_CON_PUESTOS',
      mensaje: `El comerciante tiene ${puestos === 1 ? '1 puesto asociado' : `${puestos} puestos asociados`}. Quítalo primero de sus puestos para cambiar su rol.`,
    };
  }
}

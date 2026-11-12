import { Inject, Injectable } from '@nestjs/common';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { MENSAJE_ACCESO_DENEGADO } from '../../../common/domain/mensajes.js';
import type { DbTx } from '../../../database/transaction.js';
import type { FilaPlano, Puesto } from '../domain/tipos.js';
import type { Actor } from './auditar.js';
import { PUESTOS_REPOSITORY, type PuestosRepository } from './ports/puestos.repository.js';

/**
 * Única vía por la que un comerciante obtiene puestos (RB-01, FR-025, FR-026, research R4). Los casos
 * de uso de `mis-puestos/` no usan el repositorio de puestos directamente (prueba de arquitectura).
 */
@Injectable()
export class AccesoPuestos {
  constructor(@Inject(PUESTOS_REPOSITORY) private readonly puestos: PuestosRepository) {}

  /** Puestos asociados al comerciante en este momento, en el orden del plano. */
  listarPropios(comerciante: Actor): Promise<FilaPlano[]> {
    return this.puestos.listarDeComerciante(comerciante.id);
  }

  /**
   * Devuelve el puesto solo si pertenece al comerciante, con una sola consulta
   * `WHERE id = :puesto AND merchant_id = :comerciante` (con `FOR UPDATE` si `tx`, para escribir).
   * Si no hay fila —puesto ajeno, inexistente o recién quitado— lanza el mismo 403 en los tres
   * casos, sin `details` (FR-026).
   */
  async exigirPropio(
    puestoId: string,
    comerciante: Actor,
    _ctx: ContextoPeticion,
    tx?: DbTx,
  ): Promise<Puesto> {
    const puesto = await this.puestos.buscarPropio(puestoId, comerciante.id, {
      ejecutor: tx,
      paraActualizar: tx !== undefined,
    });
    if (!puesto) throw new ErrorDominio('ACCESO_DENEGADO', MENSAJE_ACCESO_DENEGADO);
    return puesto;
  }
}

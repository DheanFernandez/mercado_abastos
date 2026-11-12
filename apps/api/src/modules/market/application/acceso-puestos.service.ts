import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { MENSAJE_ACCESO_DENEGADO } from '../../../common/domain/mensajes.js';
import {
  MAX_ID_PEDIDO,
  MAX_RUTA_AUDITADA,
  textoAuditable,
} from '../../../common/domain/texto-auditado.js';
import { redactSecrets } from '../../../common/redact.js';
import type { DbTx } from '../../../database/transaction.js';
import { esUuid } from '../domain/identificador.js';
import type { FilaPlano, Puesto } from '../domain/tipos.js';
import { AuditoriaMercado, type Actor } from './auditar.js';
import { PUESTOS_REPOSITORY, type PuestosRepository } from './ports/puestos.repository.js';

/** `entidadId` de un intento con un id que no es UUID (spec, aclaración FR-026). */
export const ID_NO_VALIDO = 'ID_NO_VALIDO';

/**
 * Única vía por la que un comerciante obtiene puestos (RB-01, FR-025, FR-026, research R4). Los casos
 * de uso de `mis-puestos/` no usan el repositorio de puestos directamente (prueba de arquitectura).
 */
@Injectable()
export class AccesoPuestos {
  private readonly logger = new Logger(AccesoPuestos.name);

  constructor(
    @Inject(PUESTOS_REPOSITORY) private readonly puestos: PuestosRepository,
    private readonly auditoria: AuditoriaMercado,
  ) {}

  /** Puestos asociados al comerciante en este momento, en el orden del plano. */
  listarPropios(comerciante: Actor): Promise<FilaPlano[]> {
    return this.puestos.listarDeComerciante(comerciante.id);
  }

  /**
   * Devuelve el puesto solo si pertenece al comerciante, con una sola consulta
   * `WHERE id = :puesto AND merchant_id = :comerciante` (con `FOR UPDATE` si hay `tx`, para escribir).
   *
   * Si no hay fila —puesto ajeno, inexistente o recién quitado— no se sabe ni se lee nada del puesto:
   * se audita ACCESO_DENEGADO con el id pedido y se lanza el mismo 403 en los tres casos, con el mismo
   * mensaje que el guard de roles y sin `details` (FR-026).
   */
  async exigirPropio(
    puestoId: string,
    comerciante: Actor,
    ctx: ContextoPeticion,
    tx?: DbTx,
  ): Promise<Puesto> {
    const puesto = await this.puestos.buscarPropio(puestoId, comerciante.id, {
      ejecutor: tx,
      paraActualizar: tx !== undefined,
    });
    if (puesto) return puesto;

    await this.auditarDenegado(puestoId, comerciante, ctx);
    throw new ErrorDominio('ACCESO_DENEGADO', MENSAJE_ACCESO_DENEGADO);
  }

  /**
   * Sin `tx`: el intento no cambió nada y su registro no debe revertirse con la transacción del caso
   * de uso (001-R6). Si la auditoría falla, queda en el log y la respuesta sigue siendo el 403.
   *
   * El id y la ruta los escribe quien hace la petición: si el id no es un UUID se guarda el marcador
   * `ID_NO_VALIDO` y el id recortado va en `idPedido`; la ruta se recorta (spec, aclaración FR-026).
   */
  private async auditarDenegado(
    puestoId: string,
    comerciante: Actor,
    ctx: ContextoPeticion,
  ): Promise<void> {
    const metodo = ctx.metodo ?? 'DESCONOCIDO';
    const ruta = textoAuditable(ctx.ruta || 'DESCONOCIDA', MAX_RUTA_AUDITADA);
    const idValido = esUuid(puestoId);
    try {
      await this.auditoria.registrar(
        {
          accion: 'ACCESO_DENEGADO',
          entidad: 'PUESTO',
          // Lo que el comerciante pidió, nunca datos del puesto (que puede no existir).
          entidadId: idValido ? puestoId : ID_NO_VALIDO,
          resultado: 'RECHAZADO',
          detalles: {
            metodo,
            ruta,
            causa: 'PUESTO_AJENO',
            ...(idValido ? {} : { idPedido: textoAuditable(puestoId, MAX_ID_PEDIDO) }),
          },
        },
        comerciante,
        ctx,
      );
    } catch (error) {
      const mensaje = error instanceof Error ? error.message || error.name : String(error);
      this.logger.error(
        `No se pudo auditar el acceso denegado a ${metodo} ${ruta}: ${redactSecrets(mensaje)}`,
      );
    }
  }
}

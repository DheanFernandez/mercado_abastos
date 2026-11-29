import { Inject, Injectable } from '@nestjs/common';
import { REEMBOLSO_ATASCADO_MS, type EstadoReembolso, type ReembolsoAdmin } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { EjecutarReembolsosUseCase } from './ejecutar-reembolsos.use-case.js';
import { esUuid } from './comun.js';
import {
  PAGOS_REPOSITORY,
  type PagosRepository,
  type ReembolsoAdminFila,
} from './ports/pagos.repository.js';

export const aReembolsoAdminDto = (r: ReembolsoAdminFila): ReembolsoAdmin => ({
  id: r.id,
  tipo: r.tipo,
  subpedidoId: r.subpedidoId,
  montoCents: r.montoCents,
  estado: r.estado,
  creadoEn: r.creadoEn.toISOString(),
  pedidoId: r.pedidoId,
  intentos: r.intentos,
  codigoError: r.codigoError,
});

/** Reembolsos para el admin. Sin filtro: los FALLIDOS y los SOLICITADOS atascados (más de 2 min). */
@Injectable()
export class ListarReembolsosAdminUseCase {
  constructor(@Inject(PAGOS_REPOSITORY) private readonly pagos: PagosRepository) {}

  async ejecutar(estado?: EstadoReembolso): Promise<ReembolsoAdminFila[]> {
    if (estado) return this.pagos.listarReembolsos([estado]);
    const filas = await this.pagos.listarReembolsos(['FALLIDO', 'SOLICITADO']);
    const limite = Date.now() - REEMBOLSO_ATASCADO_MS;
    return filas.filter((f) => f.estado === 'FALLIDO' || f.actualizadoEn.getTime() < limite);
  }
}

/** "Reintentar" un reembolso FALLIDO: misma clave de idempotencia, nunca devuelve dos veces. */
@Injectable()
export class ReintentarReembolsoUseCase {
  constructor(
    @Inject(PAGOS_REPOSITORY) private readonly pagos: PagosRepository,
    private readonly ejecutor: EjecutarReembolsosUseCase,
  ) {}

  async ejecutar(
    adminId: string,
    reembolsoId: string,
    ctx: ContextoPeticion,
  ): Promise<ReembolsoAdminFila> {
    if (!esUuid(reembolsoId)) {
      throw new ErrorDominio('NO_ENCONTRADO', 'El reembolso no existe.');
    }
    if (!(await this.pagos.buscarReembolsoAdmin(reembolsoId))) {
      throw new ErrorDominio('NO_ENCONTRADO', 'El reembolso no existe.');
    }
    await this.pagos.reintentarReembolso(reembolsoId, adminId, ctx);
    await this.ejecutor.ejecutar([reembolsoId], ctx);
    const actual = await this.pagos.buscarReembolsoAdmin(reembolsoId);
    if (!actual) throw new ErrorDominio('NO_ENCONTRADO', 'El reembolso no existe.');
    return actual;
  }
}

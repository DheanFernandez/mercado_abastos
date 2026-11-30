import { Inject, Injectable } from '@nestjs/common';
import { PAGOS_REPOSITORY, type PagosRepository } from './ports/pagos.repository.js';

/** Total cobrado y total reembolsado de un rango, para el "Resumen" del admin (spec 009). Solo lectura. */
@Injectable()
export class TotalesPagosUseCase {
  constructor(@Inject(PAGOS_REPOSITORY) private readonly pagos: PagosRepository) {}

  ejecutar(desde: Date, hasta: Date): Promise<{ cobradoCents: number; reembolsadoCents: number }> {
    return this.pagos.totalesDelPeriodo(desde, hasta);
  }
}

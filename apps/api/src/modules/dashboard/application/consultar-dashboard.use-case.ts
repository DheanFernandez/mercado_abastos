import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/http/app-exception.js';
import { DASHBOARD_REPOSITORY, type Dashboard, type DashboardRepository } from './dashboard.js';

const DIA_MS = 86_400_000;
const MAX_DIAS = 366;
/** Lima no tiene horario de verano: UTC−5 todo el año. */
const LIMA_MS = 5 * 3_600_000;

const diaAFecha = (dia: string): Date => new Date(`${dia}T00:00:00.000Z`);
const aDia = (fecha: Date): string => fecha.toISOString().slice(0, 10);

/** Hoy en Lima (AAAA-MM-DD). */
export const hoyLima = (ahora: Date = new Date()): string =>
  aDia(new Date(ahora.getTime() - LIMA_MS));

@Injectable()
export class ConsultarDashboardUseCase {
  constructor(@Inject(DASHBOARD_REPOSITORY) private readonly repo: DashboardRepository) {}

  /** `desde` y `hasta` son días de Lima, ambos incluidos. Por defecto, los últimos 7 días. */
  async ejecutar(
    desdeDia?: string,
    hastaDia?: string,
    ahora: Date = new Date(),
  ): Promise<Dashboard> {
    const hasta = hastaDia ?? hoyLima(ahora);
    const desde = desdeDia ?? aDia(new Date(diaAFecha(hasta).getTime() - 6 * DIA_MS));
    const dias = Math.round((diaAFecha(hasta).getTime() - diaAFecha(desde).getTime()) / DIA_MS) + 1;
    if (dias < 1 || dias > MAX_DIAS) {
      throw new AppException(
        'VALIDACION',
        `El rango debe ir de 1 a ${MAX_DIAS} días y "desde" no puede ser posterior a "hasta".`,
      );
    }
    // Medianoche de Lima (00:00 UTC−5 = 05:00 UTC) del primer día, hasta la medianoche posterior al último.
    const inicio = new Date(diaAFecha(desde).getTime() + LIMA_MS);
    const fin = new Date(diaAFecha(hasta).getTime() + DIA_MS + LIMA_MS);
    const datos = await this.repo.consultar(inicio, fin);

    const porDia = new Map(datos.ventasPorDia.map((v) => [v.dia, v.totalCents]));
    const ventasPorDia = Array.from({ length: dias }, (_, i) => {
      const dia = aDia(new Date(diaAFecha(desde).getTime() + i * DIA_MS));
      return { dia, totalCents: porDia.get(dia) ?? 0 };
    });
    const ventasCents = ventasPorDia.reduce((suma, v) => suma + v.totalCents, 0);
    return {
      ...datos,
      ventasPorDia,
      desde,
      hasta,
      ventasCents,
      pedidosTotal: datos.pedidosPorEstado.reduce((suma, e) => suma + e.cantidad, 0),
      ticketPromedioCents:
        datos.pedidosPagados > 0 ? Math.round(ventasCents / datos.pedidosPagados) : 0,
    };
  }
}

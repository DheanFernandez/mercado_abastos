import { Inject, Injectable } from '@nestjs/common';
import { PEDIDO_ATASCADO_HORAS } from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import { TotalesPagosUseCase } from '../../../payments/application/totales-pagos.use-case.js';
import { esPedidoActivo } from '../../domain/entrega.js';
import { MENSAJE_NO_ENCONTRADO } from '../../domain/mensajes.js';
import type {
  DisponibleDetalle,
  EntregaDetalle,
  ResumenEntregasRepartidor,
  ResumenOperativo,
} from '../../domain/tipos-entrega.js';
import type { Actor } from '../actor.js';
import { ENTREGAS_REPOSITORY, type EntregasRepository } from '../ports/entregas.repository.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mismo error para un pedido ajeno, inexistente o con id no UUID (RB-01, FR-014). */
const noEncontrado = () => new ErrorDominio('NO_ENCONTRADO', MENSAJE_NO_ENCONTRADO);
function exigirUuid(id: string): void {
  if (!UUID.test(id)) throw noEncontrado();
}

const LIMITE_LISTA = 50;

/** "Pedidos disponibles": pagados, sin repartidor y con algo por recoger (FR-001). Sin datos del cliente ni de pago. */
@Injectable()
export class ListarDisponiblesUseCase {
  constructor(@Inject(ENTREGAS_REPOSITORY) private readonly entregas: EntregasRepository) {}

  ejecutar(): Promise<DisponibleDetalle[]> {
    return this.entregas.listarDisponibles(LIMITE_LISTA);
  }
}

/** Tomar un pedido (FR-002, FR-003): atómico en SQL; devuelve el pedido ya asignado. */
@Injectable()
export class TomarPedidoUseCase {
  constructor(@Inject(ENTREGAS_REPOSITORY) private readonly entregas: EntregasRepository) {}

  async ejecutar(
    repartidor: Actor,
    pedidoId: string,
    ctx: ContextoPeticion,
  ): Promise<EntregaDetalle> {
    exigirUuid(pedidoId);
    await this.entregas.tomar(pedidoId, repartidor.id, ctx);
    const entrega = await this.entregas.buscarDeRepartidor(pedidoId, repartidor.id);
    if (!entrega) throw noEncontrado();
    return entrega;
  }
}

export interface MisEntregasResultado extends ResumenEntregasRepartidor {
  items: EntregaDetalle[];
  maximoActivos: number;
}

/** "Mis entregas": los pedidos activos primero y luego los entregados, con la ganancia acumulada (FR-004, FR-011). */
@Injectable()
export class ListarMisEntregasUseCase {
  constructor(@Inject(ENTREGAS_REPOSITORY) private readonly entregas: EntregasRepository) {}

  async ejecutar(repartidor: Actor): Promise<MisEntregasResultado> {
    const [items, resumen] = await Promise.all([
      this.entregas.listarDeRepartidor(repartidor.id, LIMITE_LISTA),
      this.entregas.resumenDeRepartidor(repartidor.id),
    ]);
    const activo = (e: EntregaDetalle) => esPedidoActivo(e.paradas.map((p) => p.estado));
    const ordenados = [...items.filter(activo), ...items.filter((e) => !activo(e))];
    return { ...resumen, items: ordenados, maximoActivos: this.entregas.maximoActivos() };
  }
}

@Injectable()
export class VerEntregaUseCase {
  constructor(@Inject(ENTREGAS_REPOSITORY) private readonly entregas: EntregasRepository) {}

  async ejecutar(repartidor: Actor, pedidoId: string): Promise<EntregaDetalle> {
    exigirUuid(pedidoId);
    const entrega = await this.entregas.buscarDeRepartidor(pedidoId, repartidor.id);
    if (!entrega) throw noEncontrado();
    return entrega;
  }
}

/** "Recogido": LISTO → RECOGIDO y liquidación, en una función SQL (FR-005, FR-006). */
@Injectable()
export class RecogerSubpedidoUseCase {
  constructor(@Inject(ENTREGAS_REPOSITORY) private readonly entregas: EntregasRepository) {}

  async ejecutar(
    repartidor: Actor,
    pedidoId: string,
    subpedidoId: string,
    ctx: ContextoPeticion,
  ): Promise<EntregaDetalle> {
    exigirUuid(pedidoId);
    exigirUuid(subpedidoId);
    await this.entregas.recoger(subpedidoId, pedidoId, repartidor.id, ctx);
    const entrega = await this.entregas.buscarDeRepartidor(pedidoId, repartidor.id);
    if (!entrega) throw noEncontrado();
    return entrega;
  }
}

/** "Entregar" con el PIN del cliente (FR-010). El PIN incorrecto y el bloqueo se informan como errores. */
@Injectable()
export class EntregarPedidoUseCase {
  constructor(@Inject(ENTREGAS_REPOSITORY) private readonly entregas: EntregasRepository) {}

  async ejecutar(
    repartidor: Actor,
    pedidoId: string,
    pin: string,
    ctx: ContextoPeticion,
  ): Promise<EntregaDetalle> {
    exigirUuid(pedidoId);
    const r = await this.entregas.entregar(pedidoId, repartidor.id, pin, ctx);
    if (r.resultado === 'PIN_INCORRECTO') {
      throw new ErrorDominio('PIN_INCORRECTO', 'El PIN no es correcto.', {
        intentosRestantes: r.intentosRestantes,
      });
    }
    if (r.resultado === 'BLOQUEADO') {
      throw new ErrorDominio(
        'ENTREGA_BLOQUEADA',
        'La entrega está bloqueada por demasiados intentos. Pide al administrador que la libere.',
      );
    }
    const entrega = await this.entregas.buscarDeRepartidor(pedidoId, repartidor.id);
    if (!entrega) throw noEncontrado();
    return entrega;
  }
}

// ---------------------------------------------------------------- Admin

/** Lima es UTC−5 todo el año (sin horario de verano). */
const DESFASE_LIMA_MS = 5 * 3_600_000;
const DIA_MS = 86_400_000;

/** Rango [desde, hasta) en hora de Lima a partir de días AAAA-MM-DD inclusivos. Por defecto, los últimos 7 días. */
export function rangoDeFechas(
  from: string | undefined,
  to: string | undefined,
  ahora = new Date(),
): { desde: Date; hasta: Date; from: string; to: string } {
  const hoy = new Date(ahora.getTime() - DESFASE_LIMA_MS).toISOString().slice(0, 10);
  const hastaDia = to ?? hoy;
  const desdeDia =
    from ?? new Date(Date.parse(`${hastaDia}T00:00:00Z`) - 6 * DIA_MS).toISOString().slice(0, 10);
  const desde = new Date(Date.parse(`${desdeDia}T00:00:00Z`) + DESFASE_LIMA_MS);
  const hasta = new Date(Date.parse(`${hastaDia}T00:00:00Z`) + DESFASE_LIMA_MS + DIA_MS);
  if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde >= hasta) {
    throw new ErrorDominio('VALIDACION', 'Revisa los datos ingresados.', {
      campos: [{ campo: 'from', mensaje: 'El rango de fechas no es válido.' }],
    });
  }
  return { desde, hasta, from: desdeDia, to: hastaDia };
}

export interface ResumenAdminResultado extends ResumenOperativo {
  from: string;
  to: string;
  cobradoCentimos: number;
  reembolsadoCentimos: number;
  liquidadoCentimos: number;
  horasAtascado: number;
}

/** "Resumen" del admin (FR-012). Cobrado y reembolsado vienen del módulo payments; lo demás, de orders. */
@Injectable()
export class ResumenAdminUseCase {
  constructor(
    @Inject(ENTREGAS_REPOSITORY) private readonly entregas: EntregasRepository,
    private readonly pagos: TotalesPagosUseCase,
  ) {}

  async ejecutar(from?: string, to?: string): Promise<ResumenAdminResultado> {
    const rango = rangoDeFechas(from, to);
    const [operativo, totales] = await Promise.all([
      this.entregas.resumenOperativo(rango.desde, rango.hasta),
      this.pagos.ejecutar(rango.desde, rango.hasta),
    ]);
    return {
      ...operativo,
      from: rango.from,
      to: rango.to,
      cobradoCentimos: totales.cobradoCents,
      reembolsadoCentimos: totales.reembolsadoCents,
      liquidadoCentimos: operativo.porPuesto.reduce((s, p) => s + p.liquidadoCentimos, 0),
      horasAtascado: PEDIDO_ATASCADO_HORAS,
    };
  }
}

@Injectable()
export class LiberarPedidoUseCase {
  constructor(@Inject(ENTREGAS_REPOSITORY) private readonly entregas: EntregasRepository) {}

  async ejecutar(admin: Actor, pedidoId: string, ctx: ContextoPeticion): Promise<void> {
    exigirUuid(pedidoId);
    await this.entregas.liberar(pedidoId, admin.id, ctx);
  }
}

@Injectable()
export class DesbloquearEntregaUseCase {
  constructor(@Inject(ENTREGAS_REPOSITORY) private readonly entregas: EntregasRepository) {}

  async ejecutar(admin: Actor, pedidoId: string, ctx: ContextoPeticion): Promise<void> {
    exigirUuid(pedidoId);
    await this.entregas.desbloquear(pedidoId, admin.id, ctx);
  }
}

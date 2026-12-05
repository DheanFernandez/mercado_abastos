import { Inject, Injectable } from '@nestjs/common';
import type {
  AccionSubpedido,
  CotizarInput,
  Cotizacion,
  CrearPedidoInput,
  EstadoSubpedido,
  FiltroPedidosAdminInput,
  PaginaInput,
} from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { AppException } from '../../../../common/http/app-exception.js';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import { AccesoPuestos } from '../../../market/application/acceso-puestos.service.js';
import { EjecutarReembolsosUseCase } from '../../../payments/application/ejecutar-reembolsos.use-case.js';
import { normalizarCodigoBusqueda } from '../../domain/codigo-pedido.js';
import { codificarCursorFecha, decodificarCursorFecha } from '../../domain/cursor.js';
import type { Pagina, PedidoDetalle, SubpedidoDetalle } from '../../domain/tipos.js';
import { MENSAJE_NO_ENCONTRADO } from '../../domain/mensajes.js';
import type { Actor } from '../actor.js';
import {
  PEDIDOS_REPOSITORY,
  type FiltroPagina,
  type PedidosRepository,
} from '../ports/pedidos.repository.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mismo error para un pedido o subpedido ajeno, inexistente o con id no UUID (RB-01, FR-020, FR-021). */
export const pedidoNoEncontrado = () => new ErrorDominio('NO_ENCONTRADO', MENSAJE_NO_ENCONTRADO);

/** Un id que no es UUID no existe (y PostgreSQL rechazaría convertirlo). */
function exigirUuid(id: string): void {
  if (!UUID.test(id)) throw pedidoNoEncontrado();
}

/** Cursor de la petición → filtro de página; un cursor inválido es un 400. */
export function filtroDePagina(pagina: PaginaInput): FiltroPagina {
  let despues = null;
  if (pagina.after !== undefined) {
    despues = decodificarCursorFecha(pagina.after);
    if (!despues) {
      throw new AppException('VALIDACION', 'Revisa los datos ingresados.', {
        details: { campos: [{ campo: 'after', mensaje: 'El cursor no es válido.' }] },
      });
    }
  }
  return { despues, limite: pagina.limit + 1 };
}

/** Recorta la fila extra y arma el cursor de la página siguiente. */
export function armarPagina<T extends { id: string; marca: string }>(
  filas: T[],
  limite: number,
): Pagina<T> {
  const items = filas.slice(0, limite);
  const ultimo = items.at(-1);
  return {
    items,
    siguiente:
      filas.length > limite && ultimo
        ? codificarCursorFecha({ marca: ultimo.marca, id: ultimo.id })
        : null,
  };
}

/** Crea el pedido (RB-03) con la clave de idempotencia del intento de checkout (FR-009 a FR-015, FR-026). */
@Injectable()
export class CrearPedidoUseCase {
  constructor(@Inject(PEDIDOS_REPOSITORY) private readonly pedidos: PedidosRepository) {}

  async ejecutar(
    cliente: Actor,
    clave: string,
    datos: CrearPedidoInput,
    ctx: ContextoPeticion,
  ): Promise<{ pedido: PedidoDetalle; creado: boolean }> {
    const resultado = await this.pedidos.crear(cliente.id, clave, datos.items, datos.address, ctx);
    const pedido = await this.pedidos.buscarDeCliente(resultado.pedidoId, cliente.id);
    if (!pedido) throw new Error('El pedido recién creado no se encuentra.');
    return { pedido, creado: !resultado.reutilizado };
  }
}

/**
 * Cotiza el carrito (spec 011, B5): subtotales por puesto, envío y total con la MISMA regla que `crear_pedido`, sin
 * reservar stock. El total cotizado es el del pedido que se cree con los mismos ítems si los precios no cambian.
 */
@Injectable()
export class CotizarPedidoUseCase {
  constructor(@Inject(PEDIDOS_REPOSITORY) private readonly pedidos: PedidosRepository) {}

  async ejecutar(datos: CotizarInput): Promise<Cotizacion> {
    const r = await this.pedidos.cotizar(datos.items);
    return {
      stalls: r.puestos.map((p) => ({
        stall: {
          stallId: p.puesto.puestoId,
          code: p.puesto.codigo,
          name: p.puesto.nombre,
          sectorName: p.puesto.sector,
        },
        itemCount: p.items,
        subtotalCents: p.subtotalCentimos,
      })),
      itemCount: r.items,
      subtotalCents: r.subtotalCentimos,
      shippingCents: r.envioCentimos,
      totalCents: r.totalCentimos,
    };
  }
}

/** "Mis pedidos": solo los del cliente, del más reciente al más antiguo (FR-020). */
@Injectable()
export class ListarMisPedidosUseCase {
  constructor(@Inject(PEDIDOS_REPOSITORY) private readonly pedidos: PedidosRepository) {}

  async ejecutar(cliente: Actor, pagina: PaginaInput): Promise<Pagina<PedidoDetalle>> {
    const filtro = filtroDePagina(pagina);
    return armarPagina(await this.pedidos.listarDeCliente(cliente.id, filtro), pagina.limit);
  }
}

@Injectable()
export class VerMiPedidoUseCase {
  constructor(@Inject(PEDIDOS_REPOSITORY) private readonly pedidos: PedidosRepository) {}

  async ejecutar(cliente: Actor, pedidoId: string): Promise<PedidoDetalle> {
    exigirUuid(pedidoId);
    const pedido = await this.pedidos.buscarDeCliente(pedidoId, cliente.id);
    if (!pedido) throw pedidoNoEncontrado();
    return pedido;
  }
}

/** El cliente cancela un subpedido PENDIENTE; el stock se devuelve en la función SQL (FR-016, FR-017). */
@Injectable()
export class CancelarSubpedidoUseCase {
  constructor(
    @Inject(PEDIDOS_REPOSITORY) private readonly pedidos: PedidosRepository,
    private readonly reembolsos: EjecutarReembolsosUseCase,
  ) {}

  async ejecutar(
    cliente: Actor,
    pedidoId: string,
    subpedidoId: string,
    ctx: ContextoPeticion,
  ): Promise<PedidoDetalle> {
    exigirUuid(pedidoId);
    exigirUuid(subpedidoId);
    const r = await this.pedidos.cambiarEstado({
      subpedidoId,
      actorId: cliente.id,
      rol: 'CLIENTE',
      accion: 'CANCELAR',
      motivo: null,
      pedidoId,
      ctx,
    });
    // Spec 008: si el pedido estaba pagado, el reembolso se ejecuta DESPUÉS de confirmar la cancelación.
    await this.reembolsos.ejecutar(r.reembolsos, ctx);
    const pedido = await this.pedidos.buscarDeCliente(pedidoId, cliente.id);
    if (!pedido) throw pedidoNoEncontrado();
    return pedido;
  }
}

/** Bandeja de subpedidos de los puestos del comerciante, con filtro por estado (FR-021). */
@Injectable()
export class BandejaComercianteUseCase {
  constructor(
    @Inject(PEDIDOS_REPOSITORY) private readonly pedidos: PedidosRepository,
    private readonly acceso: AccesoPuestos,
  ) {}

  async ejecutar(
    comerciante: Actor,
    filtros: { estado?: EstadoSubpedido; puestoId?: string; pagina: PaginaInput },
  ): Promise<Pagina<SubpedidoDetalle>> {
    const mios = (await this.acceso.listarPropios(comerciante)).map((f) => f.puesto.id);
    // Un `stallId` que no es suyo da una lista vacía, sin 403 ni pista (research R13).
    const ids = filtros.puestoId ? mios.filter((id) => id === filtros.puestoId) : mios;
    const filtro = filtroDePagina(filtros.pagina);
    const filas = await this.pedidos.listarSubpedidosDePuestos(ids, {
      ...filtro,
      estado: filtros.estado,
    });
    return armarPagina(filas, filtros.pagina.limit);
  }
}

@Injectable()
export class VerSubpedidoComercianteUseCase {
  constructor(
    @Inject(PEDIDOS_REPOSITORY) private readonly pedidos: PedidosRepository,
    private readonly acceso: AccesoPuestos,
  ) {}

  async ejecutar(comerciante: Actor, subpedidoId: string): Promise<SubpedidoDetalle> {
    exigirUuid(subpedidoId);
    const mios = (await this.acceso.listarPropios(comerciante)).map((f) => f.puesto.id);
    const sub = await this.pedidos.buscarSubpedidoDePuestos(subpedidoId, mios);
    if (!sub) throw pedidoNoEncontrado();
    return sub;
  }
}

/** Aceptar, rechazar, marcar listo o entregar un subpedido de su puesto (FR-016, FR-021). */
@Injectable()
export class CambiarEstadoComercianteUseCase {
  constructor(
    @Inject(PEDIDOS_REPOSITORY) private readonly pedidos: PedidosRepository,
    private readonly acceso: AccesoPuestos,
    private readonly reembolsos: EjecutarReembolsosUseCase,
  ) {}

  async ejecutar(
    comerciante: Actor,
    subpedidoId: string,
    accion: Exclude<AccionSubpedido, 'CANCELAR'>,
    motivo: string | null,
    ctx: ContextoPeticion,
  ): Promise<SubpedidoDetalle> {
    exigirUuid(subpedidoId);
    // La propiedad se resuelve DENTRO de la función SQL (alcance en el mismo bloqueo): ajeno → 404.
    const r = await this.pedidos.cambiarEstado({
      subpedidoId,
      actorId: comerciante.id,
      rol: 'COMERCIANTE',
      accion,
      motivo,
      pedidoId: null,
      ctx,
    });
    // Spec 008: rechazar un subpedido pagado crea el reembolso; se ejecuta tras confirmar el rechazo.
    await this.reembolsos.ejecutar(r.reembolsos, ctx);
    const mios = (await this.acceso.listarPropios(comerciante)).map((f) => f.puesto.id);
    // La acción ya se hizo con visibilidad: la respuesta puede mostrarlo aunque el pedido pase a REEMBOLSADO.
    const sub = await this.pedidos.buscarSubpedidoDePuestos(subpedidoId, mios, true);
    if (!sub) throw pedidoNoEncontrado();
    return sub;
  }
}

/** Listado de solo lectura de todos los pedidos (FR-022), con búsqueda por código (spec 011). */
@Injectable()
export class ListarPedidosAdminUseCase {
  constructor(@Inject(PEDIDOS_REPOSITORY) private readonly pedidos: PedidosRepository) {}

  async ejecutar(filtros: FiltroPedidosAdminInput): Promise<Pagina<PedidoDetalle>> {
    const filtro = filtroDePagina(filtros);
    if (filtros.code !== undefined) {
      const codigo = normalizarCodigoBusqueda(filtros.code);
      // Un texto que ningún código puede tener (p. ej. con "0" o "1") no coincide con nada.
      if (codigo === null) return { items: [], siguiente: null };
      filtro.codigo = codigo;
    }
    return armarPagina(await this.pedidos.listarTodos(filtro), filtros.limit);
  }
}

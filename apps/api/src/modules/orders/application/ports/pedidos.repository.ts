import type { AccionSubpedido, EstadoSubpedido } from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import type { CursorFecha } from '../../domain/cursor.js';
import type { PedidoDetalle, SubpedidoDetalle } from '../../domain/tipos.js';

export interface LineaPedido {
  productId: string;
  quantity: string;
}

export interface ResultadoCrear {
  pedidoId: string;
  /** `true` si la clave de idempotencia ya había creado este pedido. */
  reutilizado: boolean;
}

export interface ResultadoCotizacion {
  puestos: {
    puesto: { puestoId: string; codigo: string; nombre: string; sector: string | null };
    items: number;
    subtotalCentimos: number;
  }[];
  items: number;
  subtotalCentimos: number;
  envioCentimos: number;
  totalCentimos: number;
}

export interface ResultadoEstado {
  subpedidoId: string;
  pedidoId: string;
  estado: EstadoSubpedido;
  /** Reembolsos SOLICITADO que creó la transición (spec 008); la API los ejecuta tras confirmar. */
  reembolsos: string[];
}

export interface FiltroPagina {
  /** Búsqueda del admin por código (spec 011): ya normalizada ("AYM-AB2"); `null` = sin filtro. */
  codigo?: string | null;
  despues: CursorFecha | null;
  /** Se piden `limite + 1` filas para saber si hay otra página. */
  limite: number;
}

/**
 * Pedidos, subpedidos e ítems (specs 005+006). Las dos operaciones de escritura llaman a las funciones SQL
 * `crear_pedido` y `cambiar_estado_subpedido` (todo o nada, RB-03) y traducen sus excepciones a
 * `ErrorDominio`; las lecturas solo tocan las tablas de orders.
 */
export interface PedidosRepository {
  crear(
    clienteId: string,
    clave: string,
    items: LineaPedido[],
    /** Dirección y referencia de entrega (spec 009). */
    direccion: string,
    ctx: ContextoPeticion,
  ): Promise<ResultadoCrear>;

  cambiarEstado(datos: {
    subpedidoId: string;
    actorId: string;
    rol: 'CLIENTE' | 'COMERCIANTE';
    accion: AccionSubpedido;
    motivo: string | null;
    pedidoId: string | null;
    ctx: ContextoPeticion;
  }): Promise<ResultadoEstado>;

  /** Pedido del cliente (con todos sus subpedidos); `null` si no existe o no es suyo. */
  buscarDeCliente(pedidoId: string, clienteId: string): Promise<PedidoDetalle | null>;
  listarDeCliente(clienteId: string, filtro: FiltroPagina): Promise<PedidoDetalle[]>;
  /** Importes que tendría el pedido con esos ítems, sin reservar stock (spec 011, B5). */
  cotizar(items: LineaPedido[]): Promise<ResultadoCotizacion>;
  /** Todos los pedidos, solo para el admin (lectura); con `filtro.codigo`, solo los que coinciden. */
  listarTodos(filtro: FiltroPagina): Promise<PedidoDetalle[]>;

  /** Subpedidos de los puestos dados (el comerciante), más recientes primero. */
  listarSubpedidosDePuestos(
    puestoIds: string[],
    filtro: FiltroPagina & { estado?: EstadoSubpedido },
  ): Promise<SubpedidoDetalle[]>;
  /** Subpedido de uno de los puestos dados; `null` si no existe o es de otro puesto. */
  buscarSubpedidoDePuestos(
    subpedidoId: string,
    puestoIds: string[],
    /** `true` solo para responder a una acción que acaba de hacer el propio comerciante (spec 008). */
    incluirNoPagados?: boolean,
  ): Promise<SubpedidoDetalle | null>;
}

export const PEDIDOS_REPOSITORY = Symbol('PEDIDOS_REPOSITORY');

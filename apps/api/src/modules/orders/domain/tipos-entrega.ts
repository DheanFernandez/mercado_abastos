import type { EstadoSubpedido, ModoVenta } from '@mercado/shared';

// Tipos de dominio del flujo del repartidor (spec 009). Sin dependencias de framework.

export interface ItemDeParada {
  nombre: string;
  modoVenta: ModoVenta;
  /** Decimal con 3 decimales. */
  cantidad: string;
}

export interface ParadaDetalle {
  subpedidoId: string;
  puestoCodigo: string;
  puestoNombre: string;
  sector: string;
  estado: EstadoSubpedido;
  /** monto_liquidacion: lo que el repartidor paga al puesto. */
  montoLiquidacionCentimos: number;
  liquidado: boolean;
  items: ItemDeParada[];
}

export interface EntregaDetalle {
  pedidoId: string;
  /** Código legible AYM-XXXXXX (spec 011). */
  codigo: string;
  envioCentimos: number;
  asignadoEn: Date;
  entregadoEn: Date | null;
  clienteNombre: string;
  clienteTelefono: string;
  /** `null` en pedidos anteriores a la dirección ("Sin dirección"). */
  clienteDireccion: string | null;
  intentosPin: number;
  bloqueado: boolean;
  paradas: ParadaDetalle[];
}

export interface DisponibleDetalle {
  pedidoId: string;
  codigo: string;
  envioCentimos: number;
  pagadoEn: Date;
  paradas: { puestoCodigo: string; puestoNombre: string; sector: string; cantidadItems: number }[];
}

export interface ResumenEntregasRepartidor {
  gananciaCentimos: number;
  entregados: number;
  activos: number;
}

export interface PedidoOperativoDetalle {
  pedidoId: string;
  codigo: string;
  pagadoEn: Date;
  repartidorNombre: string | null;
  envioCentimos: number;
  horas: number;
  puedeLiberar: boolean;
  bloqueado: boolean;
}

export interface ResumenOperativo {
  porPuesto: {
    puestoCodigo: string;
    puestoNombre: string;
    liquidadoCentimos: number;
    subpedidos: number;
  }[];
  porRepartidor: {
    repartidorId: string;
    repartidorNombre: string;
    entregados: number;
    gananciaCentimos: number;
  }[];
  sinRepartidor: PedidoOperativoDetalle[];
  atascados: PedidoOperativoDetalle[];
  bloqueados: PedidoOperativoDetalle[];
}

export type ResultadoEntrega =
  | { resultado: 'ENTREGADO' }
  | { resultado: 'PIN_INCORRECTO'; intentosRestantes: number }
  | { resultado: 'BLOQUEADO' };

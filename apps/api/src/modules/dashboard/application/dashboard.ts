/** Tipos del tablero del admin (solo lectura). Los montos van en céntimos. */
export interface VentaDia {
  dia: string;
  totalCents: number;
}
export interface PedidosPorEstado {
  estado: string;
  cantidad: number;
}
export interface TopProducto {
  productId: string;
  nombre: string;
  cantidadVendida: number;
  montoCents: number;
}
export interface TopPuesto {
  stallId: string;
  codigo: string;
  nombre: string;
  liquidadoCents: number;
}
export interface DatosDashboard {
  ventasPorDia: VentaDia[];
  pedidosPorEstado: PedidosPorEstado[];
  pedidosPagados: number;
  topProductos: TopProducto[];
  topPuestos: TopPuesto[];
  entregados: number;
  gananciaRepartidoresCents: number;
}
export interface Dashboard extends DatosDashboard {
  desde: string;
  hasta: string;
  ventasCents: number;
  pedidosTotal: number;
  ticketPromedioCents: number;
}

/** Puerto de lectura: instantes [desde, hasta) ya resueltos en hora de Lima. */
export interface DashboardRepository {
  consultar(desde: Date, hasta: Date): Promise<DatosDashboard>;
}
export const DASHBOARD_REPOSITORY = Symbol('DASHBOARD_REPOSITORY');

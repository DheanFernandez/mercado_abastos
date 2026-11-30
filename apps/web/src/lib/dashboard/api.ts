import { api } from '@/lib/auth/api-client';

// GET /admin/dashboard (solo lectura, solo admin). Los montos van en céntimos.

export interface DashboardAdmin {
  desde: string;
  hasta: string;
  ventasPorDia: { dia: string; totalCents: number }[];
  pedidosPorEstado: { estado: string; cantidad: number }[];
  topProductos: {
    productId: string;
    nombre: string;
    cantidadVendida: number;
    montoCents: number;
  }[];
  topPuestos: { stallId: string; codigo: string; nombre: string; liquidadoCents: number }[];
  ventasCents: number;
  pedidosTotal: number;
  pedidosPagados: number;
  ticketPromedioCents: number;
  entregados: number;
  gananciaRepartidoresCents: number;
}

export const verDashboard = (desde: string, hasta: string) =>
  api<DashboardAdmin>(`/admin/dashboard?${new URLSearchParams({ desde, hasta }).toString()}`);

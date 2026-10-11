import type { EstadoCuenta, Rol } from './enums.js';

// Tipos de respuesta de contracts/openapi.yaml. Las fechas viajan como texto ISO 8601.

export interface Usuario {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: Rol;
  status: EstadoCuenta;
  createdAt: string;
  activatedAt: string | null;
}

export interface EntradaHistorialEstado {
  accion: 'SUSPENDER' | 'REACTIVAR';
  motivo: string;
  adminId: string;
  fecha: string;
}

export interface UsuarioDetalle extends Usuario {
  historialEstado: EntradaHistorialEstado[];
}

export interface SesionResponse {
  /** JWT de 15 min; guardar solo en memoria. */
  accessToken: string;
  /** Segundos de validez del access token. */
  expiresIn: number;
  user: Usuario;
}

export interface PaginaUsuarios {
  items: Usuario[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Mensaje {
  message: string;
}

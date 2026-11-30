import type { ModoVenta } from '@mercado/shared';
import { api } from '@/lib/auth/api-client';

// POST /ai/asistente (cliente autenticado, 10 por minuto). 503 si el servidor no tiene GEMINI_API_KEY.

export interface SugerenciaIa {
  productId: string;
  nombre: string;
  presentacion: string;
  modoVenta: ModoVenta;
  precioCentimos: number;
  puestoId: string;
  puestoCodigo: string;
  puestoNombre: string;
  cantidadMilesimas: number;
}

export interface RespuestaAsistente {
  explicacion: string;
  sugerencias: SugerenciaIa[];
}

export const asistenteDisponible = () => api<{ disponible: boolean }>('/ai/asistente/estado');

export const consultarAsistente = (texto: string) =>
  api<RespuestaAsistente>('/ai/asistente', {
    metodo: 'POST',
    cuerpo: { texto },
    tiempoLimiteMs: 40_000,
  });

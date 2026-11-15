import { EstadoCuenta, Rol } from '@mercado/shared';
import type { MotivoRevocacion } from './catalogos.js';

/** Sesión abierta en un dispositivo (FR-013 a FR-016). Su `id` es el `sid` del access token. */
export interface Sesion {
  id: string;
  usuarioId: string;
  creadaEn: Date;
  ultimaActividadEn: Date;
  /** Fijado según el rol al crear la sesión (FR-015). */
  inactividadSegundos: number;
  /** Máximo absoluto: el refresh nunca lo extiende (FR-015). */
  venceEn: Date;
  revocadaEn: Date | null;
  motivoRevocacion: MotivoRevocacion | null;
}

/** Valores configurables de FR-015 (AUTH_IDLE_* y AUTH_SESSION_MAX_SECONDS). */
export interface PoliticaSesion {
  inactividadAdminSegundos: number;
  inactividadRestoSegundos: number;
  duracionMaximaSegundos: number;
}

/** La actividad se guarda como mucho una vez por minuto por sesión (research R2). */
export const INTERVALO_ACTIVIDAD_MS = 60_000;

export function inactividadParaRol(rol: Rol, politica: PoliticaSesion): number {
  return rol === Rol.ADMIN ? politica.inactividadAdminSegundos : politica.inactividadRestoSegundos;
}

export function nuevaSesion(datos: {
  id: string;
  usuarioId: string;
  rol: Rol;
  ahora: Date;
  politica: PoliticaSesion;
}): Sesion {
  return {
    id: datos.id,
    usuarioId: datos.usuarioId,
    creadaEn: datos.ahora,
    ultimaActividadEn: datos.ahora,
    inactividadSegundos: inactividadParaRol(datos.rol, datos.politica),
    venceEn: new Date(datos.ahora.getTime() + datos.politica.duracionMaximaSegundos * 1000),
    revocadaEn: null,
    motivoRevocacion: null,
  };
}

/**
 * Sesión válida ⇔ no revocada, antes del máximo absoluto, dentro del tiempo de inactividad y con la
 * cuenta ACTIVA (data-model.md).
 */
export function esSesionValida(sesion: Sesion, estadoUsuario: EstadoCuenta, ahora: Date): boolean {
  const limiteInactividad = sesion.ultimaActividadEn.getTime() + sesion.inactividadSegundos * 1000;
  return (
    sesion.revocadaEn === null &&
    ahora.getTime() < sesion.venceEn.getTime() &&
    ahora.getTime() < limiteInactividad &&
    estadoUsuario === EstadoCuenta.ACTIVA
  );
}

export function debeRegistrarActividad(sesion: Sesion, ahora: Date): boolean {
  return ahora.getTime() - sesion.ultimaActividadEn.getTime() >= INTERVALO_ACTIVIDAD_MS;
}

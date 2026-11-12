/** Fuente de la hora actual. Las pruebas la sustituyen para avanzar el tiempo (inactividad, bloqueo). */
export interface Reloj {
  ahora(): Date;
}

export const RELOJ = Symbol('RELOJ');

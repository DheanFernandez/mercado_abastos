// Bloqueo temporal por email tras fallos seguidos (FR-010, research R5). No es un estado de la
// cuenta (FR-002): se aplica igual a emails que no existen, para no revelar cuáles están registrados.
//
// Reglas:
// - Los fallos se cuentan en una ventana que empieza con el primer fallo; si la ventana caduca,
//   el recuento vuelve a empezar.
// - Al llegar a `maxFallos`, el email queda bloqueado `bloqueoSegundos` y el recuento se vacía.
// - Un login correcto, un restablecimiento o una activación reinician el estado (SIN_FALLOS).
//
// El adaptador de Redis aplica esta misma regla en un script Lua atómico.

export interface PoliticaBloqueo {
  maxFallos: number;
  ventanaSegundos: number;
  bloqueoSegundos: number;
}

export interface EstadoFallos {
  fallos: number;
  inicioVentana: Date | null;
  bloqueadoHasta: Date | null;
}

export const SIN_FALLOS: EstadoFallos = { fallos: 0, inicioVentana: null, bloqueadoHasta: null };

export interface ResultadoBloqueo {
  bloqueado: boolean;
  /** Segundos hasta poder reintentar (cabecera `Retry-After`); 0 si no está bloqueado. */
  reintentarEnSegundos: number;
}

export function consultarBloqueo(estado: EstadoFallos, ahora: Date): ResultadoBloqueo {
  const restante = (estado.bloqueadoHasta?.getTime() ?? 0) - ahora.getTime();
  return restante > 0
    ? { bloqueado: true, reintentarEnSegundos: Math.ceil(restante / 1000) }
    : { bloqueado: false, reintentarEnSegundos: 0 };
}

export function registrarFallo(
  estado: EstadoFallos,
  ahora: Date,
  politica: PoliticaBloqueo,
): EstadoFallos {
  const ventanaVencida =
    estado.inicioVentana === null ||
    ahora.getTime() - estado.inicioVentana.getTime() >= politica.ventanaSegundos * 1000;
  const inicioVentana = ventanaVencida ? ahora : estado.inicioVentana;
  const fallos = (ventanaVencida ? 0 : estado.fallos) + 1;
  if (fallos >= politica.maxFallos) {
    return {
      fallos: 0,
      inicioVentana: null,
      bloqueadoHasta: new Date(ahora.getTime() + politica.bloqueoSegundos * 1000),
    };
  }
  return { fallos, inicioVentana, bloqueadoHasta: estado.bloqueadoHasta };
}

/**
 * Respaldo sin Redis: con los fallos que cuenta la auditoría en la ventana (posteriores al último
 * reinicio), el email está bloqueado si alcanzan el máximo.
 */
export function bloqueadoPorRecuento(fallosRecientes: number, politica: PoliticaBloqueo): boolean {
  return fallosRecientes >= politica.maxFallos;
}

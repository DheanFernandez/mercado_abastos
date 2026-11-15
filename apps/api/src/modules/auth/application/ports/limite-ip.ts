/** Acciones con límite por IP (FR-011). `token` agrupa activación y restablecimiento. */
export type AccionLimitada =
  | 'registro'
  | 'login'
  | 'refresh'
  | 'logout'
  | 'recuperacion'
  | 'token'
  // Specs 005+006: lecturas públicas del marketplace y creación de pedidos.
  | 'marketplace'
  | 'pedido';

export interface ResultadoLimite {
  permitido: boolean;
  /** Segundos hasta que se reinicia la ventana (cabecera `Retry-After`). */
  reintentarEnSegundos: number;
}

/** Ventana fija en Redis. Si Redis falla, el límite se desactiva (research R5, degradación aceptada). */
export interface LimiteIp {
  consumir(accion: AccionLimitada, ip: string): Promise<ResultadoLimite>;
}

export const LIMITE_IP = Symbol('LIMITE_IP');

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
  // `pedido` se cuenta por usuario autenticado (clave userId); `pedido_ip` es el tope alto por IP.
  | 'pedido'
  | 'pedido_ip'
  // Spec 011: cotizar el carrito (lectura), por usuario autenticado.
  | 'cotizar'
  // Spec 008: webhook de Mercado Pago (por IP); preferencia y verificación de pago (por usuario).
  | 'pagos_webhook'
  | 'pagos_preferencia'
  | 'pagos_verificar';

export interface ResultadoLimite {
  permitido: boolean;
  /** Segundos hasta que se reinicia la ventana (cabecera `Retry-After`). */
  reintentarEnSegundos: number;
}

/** Ventana fija en Redis. Si Redis falla, el límite se desactiva (research R5, degradación aceptada). */
export interface LimiteIp {
  /** `clave` es la IP o, en `pedido`, el id del usuario. */
  consumir(accion: AccionLimitada, clave: string): Promise<ResultadoLimite>;
}

export const LIMITE_IP = Symbol('LIMITE_IP');

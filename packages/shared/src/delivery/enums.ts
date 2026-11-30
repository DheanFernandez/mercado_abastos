// Constantes de la spec 009 (repartidor, liquidación y entrega con PIN).

/** Dígitos del PIN de entrega que ve el cliente. */
export const LONGITUD_PIN = 4;
/** Intentos de PIN incorrecto antes de bloquear la entrega hasta que el admin la libere. */
export const MAX_INTENTOS_PIN = 5;
/** Un pedido pagado con subpedidos sin recoger durante más de estas horas aparece como "atascado". */
export const PEDIDO_ATASCADO_HORAS = 2;
/** Pedidos activos por repartidor si `REPARTIDOR_MAX_ACTIVOS` no dice otra cosa. */
export const REPARTIDOR_MAX_ACTIVOS_DEFECTO = 3;

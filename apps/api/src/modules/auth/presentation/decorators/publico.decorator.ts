import { SetMetadata } from '@nestjs/common';

export const ES_PUBLICO = 'auth:publico';

/**
 * Ruta accesible sin sesión (registro, login, /health…). Toda ruta debe declarar `@Publico()` o
 * `@Roles(...)`; sin ninguno de los dos, los guards la deniegan (FR-030).
 */
export const Publico = () => SetMetadata(ES_PUBLICO, true);

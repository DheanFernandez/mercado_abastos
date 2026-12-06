// El nombre visible de un puesto es lógica compartida con la API: se reexporta desde @mercado/shared.
import { nombrePuesto } from '@mercado/shared';

export { nombrePuesto };

/**
 * "Puesto <código> · <nombre comercial>"; sin nombre comercial solo "Puesto <código>" (sin repetir el código).
 */
export function etiquetaPuesto(puesto: { code: string; name?: string | null }): string {
  const nombre = nombrePuesto(puesto);
  return nombre === `Puesto ${puesto.code}` ? nombre : `Puesto ${puesto.code} · ${nombre}`;
}

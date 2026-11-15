import {
  EXTENSION_POR_TIPO,
  MAX_BYTES_IMAGEN,
  TIPOS_IMAGEN,
  type TipoImagen,
} from '@mercado/shared';

// Juicio sobre el objeto realmente subido (FR-016). Función pura: el almacén entrega los datos reales
// y aquí solo se juzgan. La usan catalog (producto) y market (tienda).

export interface ObjetoSubido {
  tipo: string;
  tamanoBytes: number;
}

/**
 * El objeto existente debe ser JPG, PNG o WebP, de 1 byte a 2 MB, y su tipo real debe coincidir con la
 * extensión de la ruta que la API generó. La API no confía en lo que el cliente declaró.
 */
export function objetoValido(objeto: ObjetoSubido, extension: string): boolean {
  if (!(TIPOS_IMAGEN as readonly string[]).includes(objeto.tipo)) return false;
  if (EXTENSION_POR_TIPO[objeto.tipo as TipoImagen] !== extension) return false;
  return (
    Number.isInteger(objeto.tamanoBytes) &&
    objeto.tamanoBytes >= 1 &&
    objeto.tamanoBytes <= MAX_BYTES_IMAGEN
  );
}

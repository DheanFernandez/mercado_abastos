import { MAX_BYTES_IMAGEN } from '@mercado/shared';

/** Lado máximo tras la compresión (FR-017). */
export const LADO_MAXIMO_PX = 1280;
const CALIDADES = [0.8, 0.65, 0.5];
const TIPOS_ACEPTADOS = ['image/jpeg', 'image/png', 'image/webp'];

export interface ImagenComprimida {
  blob: Blob;
  contentType: 'image/webp';
  sizeBytes: number;
}

export class ErrorImagen extends Error {}

/** Dimensiones finales: el lado mayor queda en `LADO_MAXIMO_PX` como máximo, sin agrandar nunca. */
export function dimensionesFinales(ancho: number, alto: number): { ancho: number; alto: number } {
  const escala = Math.min(1, LADO_MAXIMO_PX / Math.max(ancho, alto));
  return {
    ancho: Math.max(1, Math.round(ancho * escala)),
    alto: Math.max(1, Math.round(alto * escala)),
  };
}

function aBlob(lienzo: HTMLCanvasElement, calidad: number): Promise<Blob | null> {
  return new Promise((resolver) => lienzo.toBlob(resolver, 'image/webp', calidad));
}

/**
 * Reduce la foto a 1280 px de lado mayor y la exporta como WebP (calidad 0,8; baja a 0,65 y 0,5 si aún
 * supera 2 MB). Si ni así cabe, avisa. El servidor vuelve a validar tipo y tamaño (FR-015).
 */
export async function comprimirImagen(archivo: File): Promise<ImagenComprimida> {
  if (!TIPOS_ACEPTADOS.includes(archivo.type)) {
    throw new ErrorImagen('La imagen debe ser JPG, PNG o WebP.');
  }
  let mapa: ImageBitmap;
  try {
    mapa = await createImageBitmap(archivo);
  } catch {
    throw new ErrorImagen('No pudimos leer esa imagen. Prueba con otra foto.');
  }
  try {
    const { ancho, alto } = dimensionesFinales(mapa.width, mapa.height);
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho;
    lienzo.height = alto;
    const contexto = lienzo.getContext('2d');
    if (!contexto) throw new ErrorImagen('Tu navegador no puede preparar la imagen.');
    contexto.drawImage(mapa, 0, 0, ancho, alto);

    let ultimo: Blob | null = null;
    for (const calidad of CALIDADES) {
      const blob = await aBlob(lienzo, calidad);
      if (!blob || blob.type !== 'image/webp') {
        throw new ErrorImagen('Tu navegador no puede preparar la imagen en WebP.');
      }
      ultimo = blob;
      if (blob.size <= MAX_BYTES_IMAGEN) break;
    }
    if (!ultimo || ultimo.size > MAX_BYTES_IMAGEN) {
      throw new ErrorImagen('La imagen sigue pesando más de 2 MB. Prueba con otra foto.');
    }
    return { blob: ultimo, contentType: 'image/webp', sizeBytes: ultimo.size };
  } finally {
    mapa.close();
  }
}

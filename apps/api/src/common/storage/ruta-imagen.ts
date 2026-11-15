import { randomUUID } from 'node:crypto';
import { EXTENSION_POR_TIPO, TIPOS_IMAGEN, type TipoImagen } from '@mercado/shared';

// Rutas de las imágenes en Storage (spec 003, research R3). Funciones puras, sin framework: la ruta
// codifica puesto y producto/tienda, así que la confirmación solo necesita compararlas (RB-01, FR-016).
// Producto: puestos/{puestoId}/productos/{productoId}/{uuid}.{ext}   Tienda: puestos/{puestoId}/tienda/{uuid}.{ext}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ES_UUID = new RegExp(`^${UUID}$`);
const EXTENSIONES = '(webp|jpg|png)';
const MAX_RUTA = 200;

const exigirUuid = (valor: string, nombre: string) => {
  if (!ES_UUID.test(valor)) throw new Error(`${nombre} no es un UUID`);
};

export function extensionDeTipo(tipo: string): 'jpg' | 'png' | 'webp' {
  if (!(TIPOS_IMAGEN as readonly string[]).includes(tipo)) {
    throw new Error(`Tipo de imagen no permitido: ${tipo}`);
  }
  return EXTENSION_POR_TIPO[tipo as TipoImagen];
}

export function rutaImagenProducto(puestoId: string, productoId: string, tipo: string): string {
  exigirUuid(puestoId, 'puestoId');
  exigirUuid(productoId, 'productoId');
  return `puestos/${puestoId}/productos/${productoId}/${randomUUID()}.${extensionDeTipo(tipo)}`;
}

export function rutaImagenTienda(puestoId: string, tipo: string): string {
  exigirUuid(puestoId, 'puestoId');
  return `puestos/${puestoId}/tienda/${randomUUID()}.${extensionDeTipo(tipo)}`;
}

export interface RutaValida {
  extension: 'jpg' | 'png' | 'webp';
}

function comprobar(ruta: string, patron: RegExp): RutaValida | null {
  if (typeof ruta !== 'string' || ruta.length === 0 || ruta.length > MAX_RUTA) return null;
  const coincidencia = patron.exec(ruta);
  if (!coincidencia) return null;
  return { extension: coincidencia[1] as RutaValida['extension'] };
}

/**
 * La ruta es exactamente la que la API habría generado para este puesto y este producto (sin `..`,
 * `//`, consultas ni saltos de línea: la expresión es estricta de principio a fin). `null` si no.
 */
export function validarRutaProducto(
  ruta: string,
  puestoId: string,
  productoId: string,
): RutaValida | null {
  if (!ES_UUID.test(puestoId) || !ES_UUID.test(productoId)) return null;
  return comprobar(
    ruta,
    new RegExp(`^puestos/${puestoId}/productos/${productoId}/${UUID}[.]${EXTENSIONES}$`),
  );
}

export function validarRutaTienda(ruta: string, puestoId: string): RutaValida | null {
  if (!ES_UUID.test(puestoId)) return null;
  return comprobar(ruta, new RegExp(`^puestos/${puestoId}/tienda/${UUID}[.]${EXTENSIONES}$`));
}

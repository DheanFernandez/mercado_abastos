import type { ConfirmarImagenInput, PermisoSubida, PermisoSubidaInput } from '@mercado/shared';
import { ErrorImagen, comprimirImagen, type ImagenComprimida } from './comprimir';

export type EtapaSubida = 'preparando' | 'subiendo' | 'registrando';

/**
 * Flujo completo de una imagen (FR-015, FR-016): comprime en el navegador, pide el permiso a la API, sube
 * a la URL firmada y confirma la ruta. Si falla un paso, nada queda registrado (la API valida la ruta).
 */
export async function subirImagen<R>(
  archivo: File,
  pedirPermiso: (datos: PermisoSubidaInput) => Promise<PermisoSubida>,
  confirmar: (datos: ConfirmarImagenInput) => Promise<R>,
  alCambiarEtapa: (etapa: EtapaSubida) => void = () => {},
): Promise<R> {
  alCambiarEtapa('preparando');
  const imagen = await comprimirImagen(archivo);
  const permiso = await pedirPermiso({
    contentType: imagen.contentType,
    sizeBytes: imagen.sizeBytes,
  });
  alCambiarEtapa('subiendo');
  await subirAUrlFirmada(permiso, imagen);
  alCambiarEtapa('registrando');
  return confirmar({ path: permiso.path });
}

/**
 * Sube el archivo a la URL firmada de Storage: `PUT` con `FormData` (cacheControl + archivo), como la
 * librería oficial. La URL es de un solo objeto y no lleva credenciales; no se registra ni se muestra.
 */
export async function subirAUrlFirmada(
  permiso: Pick<PermisoSubida, 'uploadUrl'>,
  imagen: ImagenComprimida,
): Promise<void> {
  const formulario = new FormData();
  formulario.append('cacheControl', '3600');
  formulario.append('', imagen.blob);
  let respuesta: Response;
  try {
    respuesta = await fetch(permiso.uploadUrl, { method: 'PUT', body: formulario });
  } catch {
    throw new ErrorImagen('No se pudo subir la imagen. Revisa tu internet e inténtalo de nuevo.');
  }
  if (!respuesta.ok) {
    throw new ErrorImagen('No se pudo subir la imagen. Inténtalo de nuevo.');
  }
}

import { Logger } from '@nestjs/common';
import { StorageClient } from '@supabase/storage-js';
import { ErrorDominio } from '../domain/error-dominio.js';
import type { AlmacenImagenes, InfoObjeto, PermisoSubidaAlmacen } from './almacen-imagenes.port.js';

/** Subconjunto del cliente de un bucket que usamos (permite simularlo en las pruebas). */
export interface BucketCliente {
  createSignedUploadUrl(
    path: string,
    options?: { upsert: boolean },
  ): Promise<{ data: { signedUrl: string; token: string; path: string } | null; error: unknown }>;
  info(path: string): Promise<{
    data: { size?: number; contentType?: string } | null;
    error: { status?: number | string; statusCode?: number | string; message?: string } | null;
  }>;
  remove(paths: string[]): Promise<{ data: unknown; error: unknown }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
}

/** La URL firmada de subida de Supabase caduca a las 2 horas (no es configurable). */
const VIGENCIA_SUBIDA_MS = 2 * 3600 * 1000;

const noDisponible = () =>
  new ErrorDominio(
    'SERVICIO_NO_DISPONIBLE',
    'El almacenamiento de imágenes no está disponible. Inténtalo de nuevo.',
  );

const esNoEncontrado = (error: {
  status?: number | string;
  statusCode?: number | string;
  message?: string;
}) => String(error.status ?? error.statusCode) === '404' || /not.?found/i.test(error.message ?? '');

/** Adaptador de Supabase Storage con la clave de servicio (solo vive en la API, principio III). */
export class AlmacenImagenesSupabase implements AlmacenImagenes {
  private readonly logger = new Logger(AlmacenImagenesSupabase.name);
  private readonly bucket: BucketCliente;

  constructor(
    datos: { supabaseUrl: string; claveServicio: string; bucket: string },
    bucketCliente?: BucketCliente,
  ) {
    this.bucket =
      bucketCliente ??
      (new StorageClient(`${datos.supabaseUrl.replace(/\/$/, '')}/storage/v1`, {
        apikey: datos.claveServicio,
        Authorization: `Bearer ${datos.claveServicio}`,
      }).from(datos.bucket) as unknown as BucketCliente);
  }

  async firmarSubida(
    ruta: string,
    _declarado?: { tipo: string; tamanoBytes: number },
  ): Promise<PermisoSubidaAlmacen> {
    try {
      const { data, error } = await this.bucket.createSignedUploadUrl(ruta, { upsert: false });
      if (error || !data) throw error ?? new Error('sin datos');
      return {
        uploadUrl: data.signedUrl,
        token: data.token,
        path: data.path,
        expiraEn: new Date(Date.now() + VIGENCIA_SUBIDA_MS),
      };
    } catch (error) {
      this.registrar('firmar', error);
      throw noDisponible();
    }
  }

  async info(ruta: string): Promise<InfoObjeto | null> {
    try {
      const { data, error } = await this.bucket.info(ruta);
      if (error) {
        if (esNoEncontrado(error)) return null;
        throw error;
      }
      if (!data) return null;
      return { tamanoBytes: data.size ?? 0, tipo: data.contentType ?? '' };
    } catch (error) {
      this.registrar('info', error);
      throw noDisponible();
    }
  }

  async borrar(ruta: string): Promise<void> {
    try {
      const { error } = await this.bucket.remove([ruta]);
      if (error) throw error;
    } catch (error) {
      this.registrar('borrar', error);
      throw noDisponible();
    }
  }

  urlPublica(ruta: string): string {
    return this.bucket.getPublicUrl(ruta).data.publicUrl;
  }

  /** Solo el nombre de la operación y el mensaje: nunca la ruta firmada, el token ni la clave. */
  private registrar(operacion: string, error: unknown) {
    const mensaje =
      error instanceof Error
        ? error.message
        : typeof error === 'object' && error !== null && 'message' in error
          ? String((error as { message: unknown }).message)
          : String(error);
    this.logger.error(`Storage ${operacion} falló: ${mensaje.slice(0, 200)}`);
  }
}

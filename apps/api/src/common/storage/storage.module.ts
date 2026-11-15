import { Module } from '@nestjs/common';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.schema.js';
import { ALMACEN_IMAGENES, type AlmacenImagenes } from './almacen-imagenes.port.js';
import { AlmacenImagenesMemoria } from './almacen-memoria.js';
import { AlmacenImagenesSupabase } from './almacen-supabase.js';

/**
 * Almacenamiento de imágenes (spec 003, research R4). `ALMACEN_IMAGENES=supabase` usa Supabase Storage;
 * `memoria` (desarrollo local y pruebas) usa el doble, con la subida dada por hecha al firmar para que
 * el flujo completo funcione sin Supabase (las pruebas de integración lo sustituyen por uno sin autoSubida).
 */
@Module({
  providers: [
    {
      provide: ALMACEN_IMAGENES,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): AlmacenImagenes =>
        config.ALMACEN_IMAGENES === 'supabase'
          ? new AlmacenImagenesSupabase({
              supabaseUrl: config.SUPABASE_URL,
              claveServicio: config.SUPABASE_SERVICE_ROLE_KEY,
              bucket: config.STORAGE_BUCKET,
            })
          : new AlmacenImagenesMemoria({ autoSubida: true }),
    },
  ],
  exports: [ALMACEN_IMAGENES],
})
export class StorageModule {}

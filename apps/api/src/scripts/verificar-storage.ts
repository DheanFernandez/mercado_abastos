import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AlmacenImagenesSupabase } from '../common/storage/almacen-supabase.js';

/**
 * T034a (spec 003): verificación manual de Storage REAL. Firma, sube una imagen de prueba, comprueba
 * `info`, la lee por URL pública, comprueba los límites del bucket y la borra. Lee SUPABASE_URL y
 * SUPABASE_SERVICE_ROLE_KEY de apps/api/.env.supabase (ignorado por git). Nunca imprime valores de
 * variables, claves, tokens ni URL firmadas: solo OK/FALLO y tamaños.
 *
 *   pnpm --filter api storage:verificar
 */

const archivo = fileURLToPath(new URL('../../.env.supabase', import.meta.url));
if (!existsSync(archivo)) {
  console.error('Falta apps/api/.env.supabase (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).');
  process.exit(2);
}
process.loadEnvFile(archivo);
const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.STORAGE_BUCKET ?? 'mercado-imagenes';
if (!url || !clave || clave === 'local-sin-supabase') {
  console.error('SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY ausentes o de relleno en .env.supabase.');
  process.exit(2);
}

// WebP de 1x1 píxel (24 bytes) y un PNG de 1x1 para las pruebas.
const WEBP = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const resultados: { paso: string; ok: boolean; detalle?: string }[] = [];
const paso = (nombre: string, ok: boolean, detalle?: string) => {
  resultados.push({ paso: nombre, ok, detalle });
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
};

/** Subida como la hará el navegador: PUT con FormData (cacheControl + archivo) a la URL firmada. */
async function subir(uploadUrl: string, bytes: Uint8Array, tipo: string): Promise<number> {
  const form = new FormData();
  form.append('cacheControl', '3600');
  form.append('', new Blob([bytes as BlobPart], { type: tipo }));
  const res = await fetch(uploadUrl, { method: 'PUT', body: form });
  return res.status;
}

const puesto = randomUUID();
const producto = randomUUID();
const ruta = (ext: string) => `puestos/${puesto}/productos/${producto}/${randomUUID()}.${ext}`;
const creadas: string[] = [];

const almacen = new AlmacenImagenesSupabase({ supabaseUrl: url, claveServicio: clave, bucket });

async function main() {
  // 1. Configuración del bucket (API de administración con la clave de servicio).
  const res = await fetch(`${url}/storage/v1/bucket/${bucket}`, {
    headers: { apikey: clave!, Authorization: `Bearer ${clave}` },
  });
  if (res.ok) {
    const b = (await res.json()) as {
      public: boolean;
      file_size_limit: number | null;
      allowed_mime_types: string[] | null;
    };
    paso('bucket existe', true);
    paso('bucket público', b.public === true, String(b.public));
    paso('límite de 2 MB', b.file_size_limit === 2_097_152, String(b.file_size_limit));
    const tipos = [...(b.allowed_mime_types ?? [])].sort();
    paso(
      'solo jpeg, png y webp',
      JSON.stringify(tipos) === JSON.stringify(['image/jpeg', 'image/png', 'image/webp']),
      tipos.join(', '),
    );
  } else {
    paso('bucket existe', false, `HTTP ${res.status}`);
    return;
  }

  // 2. Firmar → subir → info → URL pública, con el adaptador de producción.
  const rutaWebp = ruta('webp');
  creadas.push(rutaWebp);
  const permiso = await almacen.firmarSubida(rutaWebp, { tipo: 'image/webp', tamanoBytes: 24 });
  paso('firmar subida', permiso.path === rutaWebp && permiso.uploadUrl.length > 0);
  paso(
    'la URL firmada no es una URL pública ni lleva la clave',
    !permiso.uploadUrl.includes(clave!),
  );
  paso('antes de subir, info devuelve null', (await almacen.info(rutaWebp)) === null);

  const estado = await subir(permiso.uploadUrl, WEBP, 'image/webp');
  paso('subir con FormData (como el navegador)', estado === 200, `HTTP ${estado}`);

  const info = await almacen.info(rutaWebp);
  paso(
    'info devuelve tamaño y tipo reales',
    info !== null && info.tamanoBytes === WEBP.length && info.tipo === 'image/webp',
    info ? `${info.tamanoBytes} bytes, ${info.tipo}` : 'null',
  );

  const publica = await fetch(almacen.urlPublica(rutaWebp));
  const cuerpo = Buffer.from(await publica.arrayBuffer());
  paso(
    'lectura por URL pública (sin credenciales)',
    publica.status === 200 && cuerpo.equals(WEBP),
    `HTTP ${publica.status}, ${cuerpo.length} bytes`,
  );

  // 3. La URL firmada es de un solo uso (sin upsert) y de un solo objeto.
  const repetido = await subir(permiso.uploadUrl, WEBP, 'image/webp');
  paso('una segunda subida a la misma ruta se rechaza', repetido >= 400, `HTTP ${repetido}`);
  const otraRuta = ruta('webp');
  const sobreOtra = await fetch(
    permiso.uploadUrl.replace(encodeURI(rutaWebp), encodeURI(otraRuta)),
    {
      method: 'PUT',
      body: (() => {
        const f = new FormData();
        f.append('cacheControl', '3600');
        f.append('', new Blob([WEBP as BlobPart], { type: 'image/webp' }));
        return f;
      })(),
    },
  );
  paso(
    'la URL firmada no sirve para otra ruta',
    sobreOtra.status >= 400,
    `HTTP ${sobreOtra.status}`,
  );
  if (sobreOtra.status < 400) creadas.push(otraRuta);

  // 4. Límites del bucket: tipo no permitido y más de 2 MB.
  const rutaGif = ruta('png');
  creadas.push(rutaGif);
  const permisoGif = await almacen.firmarSubida(rutaGif, { tipo: 'image/gif', tamanoBytes: 10 });
  const gif = await subir(permisoGif.uploadUrl, Buffer.from('GIF89a'), 'image/gif');
  paso('un tipo no permitido (gif) se rechaza', gif >= 400, `HTTP ${gif}`);

  const rutaGrande = ruta('png');
  creadas.push(rutaGrande);
  const permisoGrande = await almacen.firmarSubida(rutaGrande, {
    tipo: 'image/png',
    tamanoBytes: 10,
  });
  const grande = await subir(
    permisoGrande.uploadUrl,
    Buffer.concat([PNG, Buffer.alloc(2_097_152)]),
    'image/png',
  );
  paso('más de 2 MB se rechaza', grande >= 400, `HTTP ${grande}`);

  // 5. Borrar → info null → la URL pública deja de servir.
  await almacen.borrar(rutaWebp);
  paso('después de borrar, info devuelve null', (await almacen.info(rutaWebp)) === null);
  // La CDN puede seguir sirviendo la copia en caché de un objeto ya borrado (hasta `cache-control`).
  const tras = await fetch(`${almacen.urlPublica(rutaWebp)}?sin-cache=${randomUUID()}`);
  paso(
    'después de borrar, la URL pública sin caché responde 4xx',
    tras.status >= 400,
    `HTTP ${tras.status}`,
  );
  const enCache = await fetch(almacen.urlPublica(rutaWebp));
  console.log(
    `NOTA  la URL pública exacta (con caché de la CDN) responde HTTP ${enCache.status}; cache-control: ${enCache.headers.get('cache-control') ?? 'ausente'}`,
  );
  await almacen.borrar(rutaWebp);
  paso('borrar un objeto inexistente no es un error', true);
}

try {
  await main();
} catch (error) {
  paso(
    'ejecución sin excepciones',
    false,
    error instanceof Error ? error.message.slice(0, 160) : 'error',
  );
} finally {
  // Limpieza: nada de los objetos de prueba debe quedar en el bucket.
  for (const r of creadas) {
    try {
      await almacen.borrar(r);
    } catch {
      /* ya borrado o inexistente */
    }
  }
  let quedan = 0;
  for (const r of creadas) if ((await almacen.info(r).catch(() => null)) !== null) quedan++;
  paso('no quedan objetos de prueba', quedan === 0, `${quedan} restantes`);
  const fallos = resultados.filter((r) => !r.ok).length;
  console.log(`\n${resultados.length - fallos}/${resultados.length} comprobaciones correctas`);
  process.exit(fallos === 0 ? 0 : 1);
}

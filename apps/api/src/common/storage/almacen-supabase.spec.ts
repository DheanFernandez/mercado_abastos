import { AlmacenImagenesSupabase, type BucketCliente } from './almacen-supabase.js';

const RUTA = 'puestos/a/tienda/b.webp';
const DATOS = { supabaseUrl: 'https://x.supabase.co', claveServicio: 'clave-secreta', bucket: 'b' };

function bucket(parcial: Partial<BucketCliente> = {}): BucketCliente {
  return {
    createSignedUploadUrl: async (path) => ({
      data: {
        signedUrl: `https://x.supabase.co/storage/v1/object/upload/sign/b/${path}?token=t`,
        token: 't',
        path,
      },
      error: null,
    }),
    info: async () => ({ data: { size: 1234, contentType: 'image/webp' }, error: null }),
    remove: async () => ({ data: [], error: null }),
    getPublicUrl: (path) => ({
      data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/b/${path}` },
    }),
    ...parcial,
  };
}

describe('adaptador de Supabase Storage', () => {
  it('firma la subida sin upsert y devuelve la URL, el token y una caducidad de 2 horas', async () => {
    const llamadas: unknown[] = [];
    const almacen = new AlmacenImagenesSupabase(
      DATOS,
      bucket({
        createSignedUploadUrl: async (path, opciones) => {
          llamadas.push(opciones);
          return { data: { signedUrl: 'https://u?token=t', token: 't', path }, error: null };
        },
      }),
    );
    const antes = Date.now();
    const permiso = await almacen.firmarSubida(RUTA, { tipo: 'image/webp', tamanoBytes: 10 });
    expect(llamadas).toEqual([{ upsert: false }]);
    expect(permiso).toMatchObject({ uploadUrl: 'https://u?token=t', token: 't', path: RUTA });
    expect(permiso.expiraEn.getTime() - antes).toBeGreaterThan(2 * 3600 * 1000 - 5000);
  });

  it('info devuelve tamaño y tipo reales, y null si el objeto no existe', async () => {
    expect(await new AlmacenImagenesSupabase(DATOS, bucket()).info(RUTA)).toEqual({
      tamanoBytes: 1234,
      tipo: 'image/webp',
    });
    const sinObjeto = bucket({
      info: async () => ({ data: null, error: { status: 404, message: 'Object not found' } }),
    });
    expect(await new AlmacenImagenesSupabase(DATOS, sinObjeto).info(RUTA)).toBeNull();
  });

  it('un fallo del servicio se convierte en SERVICIO_NO_DISPONIBLE sin filtrar la clave', async () => {
    const roto = bucket({
      createSignedUploadUrl: async () => ({ data: null, error: new Error('boom clave-secreta') }),
      info: async () => ({ data: null, error: { status: 500, message: 'caído' } }),
      remove: async () => ({ data: null, error: new Error('no') }),
    });
    const almacen = new AlmacenImagenesSupabase(DATOS, roto);
    for (const operacion of [
      () => almacen.firmarSubida(RUTA, { tipo: 'image/webp', tamanoBytes: 1 }),
      () => almacen.info(RUTA),
      () => almacen.borrar(RUTA),
    ]) {
      const error = await operacion().catch((e: unknown) => e);
      expect(error).toMatchObject({ codigo: 'SERVICIO_NO_DISPONIBLE' });
      expect(JSON.stringify(error)).not.toContain('clave-secreta');
      expect((error as Error).message).not.toContain('clave-secreta');
    }
  });

  it('borra por ruta y construye la URL pública', async () => {
    const borrados: string[][] = [];
    const almacen = new AlmacenImagenesSupabase(
      DATOS,
      bucket({
        remove: async (paths) => {
          borrados.push(paths);
          return { data: [], error: null };
        },
      }),
    );
    await almacen.borrar(RUTA);
    expect(borrados).toEqual([[RUTA]]);
    expect(almacen.urlPublica(RUTA)).toBe(
      `https://x.supabase.co/storage/v1/object/public/b/${RUTA}`,
    );
  });
});

import { AlmacenImagenesMemoria } from './almacen-memoria.js';

const RUTA = 'puestos/a/tienda/b.webp';

describe('doble en memoria del almacén de imágenes', () => {
  it('firma una ruta, no la da por subida y la da por subida con simularSubida', async () => {
    const almacen = new AlmacenImagenesMemoria();
    const permiso = await almacen.firmarSubida(RUTA, { tipo: 'image/webp', tamanoBytes: 100 });
    expect(permiso.path).toBe(RUTA);
    expect(permiso.uploadUrl).toContain(permiso.token);
    expect(almacen.firmadas.get(RUTA)).toBe(permiso.token);
    expect(await almacen.info(RUTA)).toBeNull();
    almacen.simularSubida(RUTA, 'image/webp', 100);
    expect(await almacen.info(RUTA)).toEqual({ tipo: 'image/webp', tamanoBytes: 100 });
  });

  it('con autoSubida el objeto existe al firmar, con el tipo y tamaño declarados', async () => {
    const almacen = new AlmacenImagenesMemoria({ autoSubida: true });
    await almacen.firmarSubida(RUTA, { tipo: 'image/png', tamanoBytes: 7 });
    expect(await almacen.info(RUTA)).toEqual({ tipo: 'image/png', tamanoBytes: 7 });
  });

  it('borrar elimina el objeto, lo registra y no falla si no existía', async () => {
    const almacen = new AlmacenImagenesMemoria();
    almacen.simularSubida(RUTA, 'image/webp', 1);
    await almacen.borrar(RUTA);
    await almacen.borrar('otra.webp');
    expect(await almacen.info(RUTA)).toBeNull();
    expect(almacen.borrados).toEqual([RUTA, 'otra.webp']);
  });

  it('provocarFallo hace que la operación lance SERVICIO_NO_DISPONIBLE hasta restablecer', async () => {
    const almacen = new AlmacenImagenesMemoria();
    almacen.provocarFallo('firmar');
    await expect(
      almacen.firmarSubida(RUTA, { tipo: 'image/webp', tamanoBytes: 1 }),
    ).rejects.toMatchObject({ codigo: 'SERVICIO_NO_DISPONIBLE' });
    expect(await almacen.info(RUTA)).toBeNull();
    almacen.restablecer();
    await expect(
      almacen.firmarSubida(RUTA, { tipo: 'image/webp', tamanoBytes: 1 }),
    ).resolves.toBeTruthy();
  });

  it('urlPublica construye la URL de lectura pública', () => {
    expect(new AlmacenImagenesMemoria({ urlBase: 'http://x/' }).urlPublica(RUTA)).toBe(
      `http://x/object/public/${RUTA}`,
    );
  });
});

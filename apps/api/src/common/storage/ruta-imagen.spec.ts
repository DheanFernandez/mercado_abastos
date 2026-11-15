import { randomUUID } from 'node:crypto';
import {
  extensionDeTipo,
  rutaImagenProducto,
  rutaImagenTienda,
  validarRutaProducto,
  validarRutaTienda,
} from './ruta-imagen.js';

const PUESTO = randomUUID();
const PRODUCTO = randomUUID();
const OTRO = randomUUID();

describe('ruta de imagen (FR-015, FR-016)', () => {
  it('FR-015 construye la ruta de producto bajo el puesto con extensión derivada del tipo', () => {
    const ruta = rutaImagenProducto(PUESTO, PRODUCTO, 'image/webp');
    expect(ruta).toMatch(
      new RegExp(`^puestos/${PUESTO}/productos/${PRODUCTO}/[0-9a-f-]{36}\\.webp$`),
    );
    expect(rutaImagenProducto(PUESTO, PRODUCTO, 'image/jpeg')).toMatch(/\.jpg$/);
    expect(rutaImagenProducto(PUESTO, PRODUCTO, 'image/png')).toMatch(/\.png$/);
  });

  it('FR-015 cada ruta generada es distinta (el nombre lo decide la API)', () => {
    expect(rutaImagenProducto(PUESTO, PRODUCTO, 'image/webp')).not.toBe(
      rutaImagenProducto(PUESTO, PRODUCTO, 'image/webp'),
    );
  });

  it('FR-019 construye la ruta de tienda bajo el puesto', () => {
    expect(rutaImagenTienda(PUESTO, 'image/webp')).toMatch(
      new RegExp(`^puestos/${PUESTO}/tienda/[0-9a-f-]{36}\\.webp$`),
    );
  });

  it('extensionDeTipo rechaza un tipo desconocido', () => {
    expect(extensionDeTipo('image/webp')).toBe('webp');
    expect(() => extensionDeTipo('image/gif')).toThrow();
  });

  it('FR-016 una ruta construida por la API es válida para su mismo puesto y producto', () => {
    const ruta = rutaImagenProducto(PUESTO, PRODUCTO, 'image/png');
    expect(validarRutaProducto(ruta, PUESTO, PRODUCTO)).toEqual({ extension: 'png' });
    const tienda = rutaImagenTienda(PUESTO, 'image/jpeg');
    expect(validarRutaTienda(tienda, PUESTO)).toEqual({ extension: 'jpg' });
  });

  it('RB-01 FR-016 se rechaza la ruta de otro puesto o de otro producto', () => {
    const ruta = rutaImagenProducto(OTRO, PRODUCTO, 'image/webp');
    expect(validarRutaProducto(ruta, PUESTO, PRODUCTO)).toBeNull();
    expect(
      validarRutaProducto(rutaImagenProducto(PUESTO, OTRO, 'image/webp'), PUESTO, PRODUCTO),
    ).toBeNull();
    expect(validarRutaTienda(rutaImagenTienda(OTRO, 'image/webp'), PUESTO)).toBeNull();
  });

  it('FR-016 una ruta de tienda no vale para un producto ni al revés', () => {
    expect(
      validarRutaProducto(rutaImagenTienda(PUESTO, 'image/webp'), PUESTO, PRODUCTO),
    ).toBeNull();
    expect(
      validarRutaTienda(rutaImagenProducto(PUESTO, PRODUCTO, 'image/webp'), PUESTO),
    ).toBeNull();
  });

  it.each([
    ['recorrido con ..', `puestos/${PUESTO}/productos/${PRODUCTO}/../${randomUUID()}.webp`],
    ['doble barra', `puestos/${PUESTO}/productos/${PRODUCTO}//${randomUUID()}.webp`],
    ['barra inicial', `/puestos/${PUESTO}/productos/${PRODUCTO}/${randomUUID()}.webp`],
    ['extensión desconocida', `puestos/${PUESTO}/productos/${PRODUCTO}/${randomUUID()}.gif`],
    ['sin extensión', `puestos/${PUESTO}/productos/${PRODUCTO}/${randomUUID()}`],
    [
      'UUID en mayúsculas',
      `puestos/${PUESTO}/productos/${PRODUCTO}/${randomUUID().toUpperCase()}.webp`,
    ],
    ['nombre que no es UUID', `puestos/${PUESTO}/productos/${PRODUCTO}/foto.webp`],
    ['con consulta', `puestos/${PUESTO}/productos/${PRODUCTO}/${randomUUID()}.webp?token=abc`],
    ['con salto de línea', `puestos/${PUESTO}/productos/${PRODUCTO}/${randomUUID()}.webp\n`],
    ['prefijo distinto', `otro/${PUESTO}/productos/${PRODUCTO}/${randomUUID()}.webp`],
    ['vacía', ''],
    ['demasiado larga', `puestos/${PUESTO}/productos/${PRODUCTO}/${'a'.repeat(200)}.webp`],
  ])('FR-016 se rechaza una ruta mal formada: %s', (_caso, ruta) => {
    expect(validarRutaProducto(ruta, PUESTO, PRODUCTO)).toBeNull();
  });

  it('un id de puesto o de producto que no es UUID no construye ruta', () => {
    expect(() => rutaImagenProducto('no-uuid', PRODUCTO, 'image/webp')).toThrow();
    expect(() => rutaImagenTienda('../x', 'image/webp')).toThrow();
  });
});

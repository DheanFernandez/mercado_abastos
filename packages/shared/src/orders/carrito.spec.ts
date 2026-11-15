import { describe, expect, it } from 'vitest';
import {
  agregarAlCarrito,
  agruparPorPuesto,
  cambiarCantidad,
  carritoVacio,
  leerCarrito,
  quitarDelCarrito,
  serializarCarrito,
  totalCarrito,
  type LineaCarrito,
} from './carrito.js';

const platano: LineaCarrito = {
  productId: 'p1',
  stallId: 's1',
  stallCode: 'FRU-01',
  stallName: 'Frutas Rosa',
  nombre: 'Plátano de seda',
  modoVenta: 'POR_KILO',
  presentacion: 'kg',
  precioCentimos: 350,
  cantidadMilesimas: 250,
  imagenUrl: null,
};
const palta: LineaCarrito = {
  ...platano,
  productId: 'p2',
  stallId: 's2',
  stallCode: 'FRU-02',
  stallName: 'Frutas Luis',
  nombre: 'Palta fuerte',
  modoVenta: 'POR_UNIDAD',
  presentacion: 'unidad',
  precioCentimos: 200,
  cantidadMilesimas: 3000,
};

function agregar(...lineas: LineaCarrito[]) {
  let carrito = carritoVacio();
  for (const linea of lineas) {
    const r = agregarAlCarrito(carrito, linea);
    if (!r.ok) throw new Error(r.error);
    carrito = r.carrito;
  }
  return carrito;
}

describe('carrito puro (FR-007, FR-008)', () => {
  it('FR-007 agrupa por puesto con subtotal por puesto y total general', () => {
    const carrito = agregar(platano, palta);
    const grupos = agruparPorPuesto(carrito);
    expect(grupos.map((g) => g.stallCode)).toEqual(['FRU-01', 'FRU-02']);
    expect(grupos.map((g) => g.subtotalCentimos)).toEqual([88, 600]);
    expect(totalCarrito(carrito)).toBe(688);
  });

  it('FR-007 agregar el mismo producto suma las cantidades', () => {
    const carrito = agregar(platano, platano);
    expect(carrito.lineas).toHaveLength(1);
    expect(carrito.lineas[0]?.cantidadMilesimas).toBe(500);
  });

  it('FR-008 rechaza cantidades inválidas por modo y no altera el carrito', () => {
    const base = agregar(platano);
    expect(agregarAlCarrito(base, { ...palta, cantidadMilesimas: 1500 }).ok).toBe(false);
    expect(agregarAlCarrito(base, { ...platano, cantidadMilesimas: 100 }).ok).toBe(false);
    expect(cambiarCantidad(base, 'p1', 300).ok).toBe(false);
    expect(cambiarCantidad(base, 'zz', 250).ok).toBe(false);
    expect(base.lineas[0]?.cantidadMilesimas).toBe(250);
  });

  it('FR-008 cambiar cantidad y quitar', () => {
    const base = agregar(platano, palta);
    const cambiado = cambiarCantidad(base, 'p1', 1000);
    expect(cambiado.ok && cambiado.carrito.lineas[0]?.cantidadMilesimas).toBe(1000);
    expect(quitarDelCarrito(base, 'p1').lineas.map((l) => l.productId)).toEqual(['p2']);
  });

  it('FR-007 serializar y leer conserva el carrito', () => {
    const carrito = agregar(platano, palta);
    expect(leerCarrito(serializarCarrito(carrito))).toEqual(carrito);
  });

  it('FR-007 JSON corrupto, de otra versión o con líneas inválidas → carrito vacío', () => {
    const vacio = carritoVacio();
    expect(leerCarrito(null)).toEqual(vacio);
    expect(leerCarrito('{no es json')).toEqual(vacio);
    expect(leerCarrito('null')).toEqual(vacio);
    expect(leerCarrito(JSON.stringify({ version: 2, lineas: [] }))).toEqual(vacio);
    expect(leerCarrito(JSON.stringify({ version: 1, lineas: [{ productId: 1 }] }))).toEqual(vacio);
    const mala = { ...platano, cantidadMilesimas: 100 };
    expect(leerCarrito(JSON.stringify({ version: 1, lineas: [mala] }))).toEqual(vacio);
    expect(leerCarrito(JSON.stringify({ version: 1, lineas: [platano, platano] }))).toEqual(vacio);
  });
});

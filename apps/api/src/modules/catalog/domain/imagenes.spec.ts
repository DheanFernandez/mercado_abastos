import { esPrimeraImagen, nuevaPrincipalTrasQuitar, posicionLibre } from './imagenes.js';

describe('imágenes de un producto (FR-016 a FR-018)', () => {
  it('FR-017 la posición libre más baja se reutiliza y con 3 ocupadas no hay ninguna', () => {
    expect(posicionLibre([])).toBe(1);
    expect(posicionLibre([1])).toBe(2);
    expect(posicionLibre([1, 3])).toBe(2);
    expect(posicionLibre([2, 3])).toBe(1);
    expect(posicionLibre([1, 2, 3])).toBeNull();
  });

  it('FR-017 la primera imagen es la principal y las siguientes no', () => {
    expect(esPrimeraImagen(0)).toBe(true);
    expect(esPrimeraImagen(1)).toBe(false);
    expect(esPrimeraImagen(2)).toBe(false);
  });

  it('FR-018 al quitar la principal pasa la de menor posición; sin restantes, ninguna', () => {
    expect(
      nuevaPrincipalTrasQuitar([
        { id: 'c', posicion: 3 },
        { id: 'b', posicion: 2 },
      ]),
    ).toBe('b');
    expect(nuevaPrincipalTrasQuitar([{ id: 'a', posicion: 1 }])).toBe('a');
    expect(nuevaPrincipalTrasQuitar([])).toBeNull();
  });
});

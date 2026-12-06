import { describe, expect, it } from 'vitest';
import {
  ALFABETO_CODIGO,
  CODIGO_PEDIDO_REGEX,
  esCodigoPedido,
  generarCodigoPedido,
  normalizarCodigoBusqueda,
} from './codigo-pedido.js';

describe('FR-021 código de pedido', () => {
  it('el alfabeto tiene 30 símbolos y no incluye 0, O, 1, I, L ni U', () => {
    expect(ALFABETO_CODIGO).toHaveLength(30);
    expect(new Set(ALFABETO_CODIGO).size).toBe(30);
    for (const prohibido of '01OILU') expect(ALFABETO_CODIGO).not.toContain(prohibido);
  });

  it('10 000 códigos generados cumplen el formato y no usan símbolos ambiguos', () => {
    for (let i = 0; i < 10_000; i++) {
      const codigo = generarCodigoPedido();
      expect(codigo).toMatch(CODIGO_PEDIDO_REGEX);
      expect(codigo.slice(4)).not.toMatch(/[01OILU]/);
    }
  });

  it('con un azar fijo es determinista y cubre los extremos del alfabeto', () => {
    expect(generarCodigoPedido(() => 0)).toBe('AYM-222222');
    expect(generarCodigoPedido(() => 0.999999)).toBe('AYM-ZZZZZZ');
  });

  it('esCodigoPedido acepta solo el formato exacto', () => {
    expect(esCodigoPedido('AYM-7K3QXM')).toBe(true);
    for (const malo of [
      'AYM-7K3QX',
      'AYM-7K3QXMM',
      'aym-7k3qxm',
      'AYM-7K3QX0',
      'AYM-7K3QXO',
      'XXX-7K3QXM',
      '',
    ]) {
      expect(esCodigoPedido(malo), malo).toBe(false);
    }
  });

  it('normaliza lo que escribe el admin', () => {
    expect(normalizarCodigoBusqueda('aym-ab2cd3')).toBe('AYM-AB2CD3');
    expect(normalizarCodigoBusqueda(' ab2 cd3 ')).toBe('AYM-AB2CD3');
    expect(normalizarCodigoBusqueda('AYMAB2CD3')).toBe('AYM-AB2CD3');
    expect(normalizarCodigoBusqueda('ab2')).toBe('AYM-AB2');
  });

  it('rechaza entradas que ningún código puede tener', () => {
    for (const mala of [
      '',
      '   ',
      'AYM-',
      'ab1',
      'ab0cd3',
      'ab2cd3x',
      'ab%cd3',
      "a'b",
      'ABCDEFGHJ',
    ]) {
      expect(normalizarCodigoBusqueda(mala), mala).toBeNull();
    }
  });
});

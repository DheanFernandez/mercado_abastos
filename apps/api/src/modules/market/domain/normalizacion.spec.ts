import { DIAS_SEMANA } from '@mercado/shared';
import {
  horarioInicial,
  nombreTiendaInicial,
  normalizarCodigo,
  normalizarNumero,
  normalizarTexto,
} from './normalizacion.js';

describe('normalización del mercado', () => {
  it('FR-003 el código y el número se recortan y se pasan a mayúsculas', () => {
    expect(normalizarCodigo('  c-01 ')).toBe('C-01');
    expect(normalizarNumero(' 12a')).toBe('12A');
  });

  it('FR-001 los textos se recortan y uno vacío queda como null', () => {
    expect(normalizarTexto('  Carnes ')).toBe('Carnes');
    expect(normalizarTexto('   ')).toBeNull();
    expect(normalizarTexto(null)).toBeNull();
  });

  it('FR-018 la tienda inicial se llama "Puesto <código>"', () => {
    expect(nombreTiendaInicial('C-01')).toBe('Puesto C-01');
  });

  it('FR-018 R9 el horario inicial tiene los 7 días cerrados, de lunes a domingo', () => {
    const horario = horarioInicial();
    expect(horario.map((d) => d.day)).toEqual([...DIAS_SEMANA]);
    expect(horario.every((d) => d.closed)).toBe(true);
    // Cada llamada devuelve una copia nueva.
    expect(horarioInicial()).not.toBe(horario);
  });
});

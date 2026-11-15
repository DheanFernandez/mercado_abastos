import { describe, expect, it } from 'vitest';
import { codificarCursor, decodificarCursor } from './cursor.js';

const ID = '6f1c1e9e-2f7a-4d3b-9c55-0d5b1f3a7e21';

describe('cursor de paginación del marketplace', () => {
  it('FR-003 codifica y decodifica el último par (nombre, id)', () => {
    const cursor = { nombre: 'platano de seda', id: ID };
    expect(decodificarCursor(codificarCursor(cursor))).toEqual(cursor);
  });

  it('FR-003 el cursor es opaco y seguro para una URL', () => {
    expect(codificarCursor({ nombre: 'piña/ñ?&=', id: ID })).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('FR-003 un cursor manipulado, truncado o de otra forma se rechaza', () => {
    const bueno = codificarCursor({ nombre: 'a', id: ID });
    for (const malo of [
      '',
      'no-es-base64-json',
      bueno.slice(0, 10),
      Buffer.from('{"n":1,"i":"x"}').toString('base64url'),
      Buffer.from(`{"n":"a","i":"${ID}","extra":1}`).toString('base64url'),
      Buffer.from('[1,2]').toString('base64url'),
    ]) {
      expect(decodificarCursor(malo), malo).toBeNull();
    }
  });
});

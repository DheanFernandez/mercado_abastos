import { describe, expect, it } from 'vitest';
import {
  ORDENES_CURSOR,
  codificarCursor,
  decodificarCursor,
  type CursorProductos,
} from './cursor.js';

const ID = '6f1c1e9e-2f7a-4d3b-9c55-0d5b1f3a7e21';

const EJEMPLOS: Record<(typeof ORDENES_CURSOR)[number], CursorProductos> = {
  nombre: { orden: 'nombre', valor: 'platano de seda', id: ID },
  precio_asc: { orden: 'precio_asc', valor: '350', id: ID },
  precio_desc: { orden: 'precio_desc', valor: '1200', id: ID },
  recientes: { orden: 'recientes', valor: '2026-12-04 22:12:00.123456+00', id: ID },
};

describe('cursor de paginación del marketplace', () => {
  it('FR-024 codifica y decodifica el último par (valor, id) de los 4 órdenes', () => {
    for (const orden of ORDENES_CURSOR) {
      const cursor = EJEMPLOS[orden];
      expect(decodificarCursor(codificarCursor(cursor), orden), orden).toEqual(cursor);
    }
  });

  it('FR-003 el cursor es opaco y seguro para una URL', () => {
    expect(codificarCursor({ orden: 'nombre', valor: 'piña/ñ?&=', id: ID })).toMatch(
      /^[A-Za-z0-9_-]+$/,
    );
  });

  it('FR-024 un cursor de otro orden se rechaza', () => {
    for (const orden of ORDENES_CURSOR) {
      for (const otro of ORDENES_CURSOR.filter((o) => o !== orden)) {
        expect(
          decodificarCursor(codificarCursor(EJEMPLOS[orden]), otro),
          `${orden}→${otro}`,
        ).toBeNull();
      }
    }
  });

  it('FR-003 un cursor manipulado, truncado o de otra forma se rechaza', () => {
    const bueno = codificarCursor(EJEMPLOS.nombre);
    for (const malo of [
      '',
      'no-es-base64-json',
      bueno.slice(0, 10),
      Buffer.from('{"o":"nombre","v":1,"i":"x"}').toString('base64url'),
      Buffer.from(`{"o":"nombre","v":"a","i":"${ID}","extra":1}`).toString('base64url'),
      Buffer.from(`{"o":"otro","v":"a","i":"${ID}"}`).toString('base64url'),
      Buffer.from('[1,2]').toString('base64url'),
    ]) {
      expect(decodificarCursor(malo, 'nombre'), malo).toBeNull();
    }
  });

  it('FR-024 un valor con formato inválido para su orden se rechaza (sin llegar a SQL)', () => {
    const mal = (o: string, v: string) =>
      Buffer.from(JSON.stringify({ o, v, i: ID })).toString('base64url');
    expect(decodificarCursor(mal('precio_asc', '12; drop table'), 'precio_asc')).toBeNull();
    expect(decodificarCursor(mal('precio_asc', '-5'), 'precio_asc')).toBeNull();
    expect(decodificarCursor(mal('recientes', 'ayer'), 'recientes')).toBeNull();
    expect(decodificarCursor(mal('recientes', '2026-12-04'), 'recientes')).toBeNull();
  });

  it('FR-024 el cursor antiguo { n, i } sigue valiendo, pero solo con orden = nombre', () => {
    const antiguo = Buffer.from(JSON.stringify({ n: 'platano', i: ID })).toString('base64url');
    expect(decodificarCursor(antiguo, 'nombre')).toEqual({
      orden: 'nombre',
      valor: 'platano',
      id: ID,
    });
    expect(decodificarCursor(antiguo, 'precio_asc')).toBeNull();
    expect(decodificarCursor(antiguo, 'recientes')).toBeNull();
  });
});

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  almacenDe,
  crearCategoria,
  crearProducto,
  puestoDe,
  type CategoriaCreada,
} from './setup/catalogo.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { API } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Spec 011 (B2/B4): filtro por categoría (slug o id), 4 órdenes con cursor compuesto, total y errores 400.

interface Item {
  id: string;
  name: string;
  priceCents: number;
}
interface Pagina {
  items: Item[];
  nextCursor: string | null;
  total: number;
}

describe('catálogo: orden, total y cursor (spec 011)', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  let m: SesionDePrueba;
  let puesto: { id: string };
  let frutas: CategoriaCreada;
  let verduras: CategoriaCreada;

  const get = (ruta: string) => request(t.http).get(`${API}${ruta}`).set(desdeIp(ipAleatoria()));

  /** Recorre todas las páginas con el cursor y devuelve los ids en orden. */
  async function recorrer(consulta: string, limit = 3): Promise<Item[]> {
    const todos: Item[] = [];
    let after: string | null = null;
    for (let i = 0; i < 20; i++) {
      const res = await get(
        `/marketplace/products?${consulta}&limit=${limit}${after ? `&after=${encodeURIComponent(after)}` : ''}`,
      ).expect(200);
      const pagina = res.body as Pagina;
      todos.push(...pagina.items);
      after = pagina.nextCursor;
      if (!after) break;
    }
    return todos;
  }

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    almacenDe(t);
    admin = await sesionDe(t, 'ADMIN');
    m = await sesionDe(t, 'COMERCIANTE');
    puesto = await puestoDe(t, admin, m);
    frutas = await crearCategoria(t, admin, 'Frutas');
    verduras = await crearCategoria(t, admin, 'Verduras');
    // 7 frutas, con precios repetidos a propósito (desempate por id) y 2 verduras.
    const precios = [300, 300, 300, 450, 450, 200, 900];
    for (const [i, precio] of precios.entries()) {
      await crearProducto(t, m, puesto.id, frutas.id, {
        name: `Fruta ${i + 1}`,
        priceCents: precio,
      });
    }
    await crearProducto(t, m, puesto.id, verduras.id, { name: 'Zanahoria', priceCents: 150 });
    await crearProducto(t, m, puesto.id, verduras.id, { name: 'Acelga', priceCents: 150 });
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('el total cuenta todos los resultados del filtro, no solo la página', async () => {
    const res = await get('/marketplace/products?limit=2').expect(200);
    expect((res.body as Pagina).total).toBe(9);
    expect((res.body as Pagina).items).toHaveLength(2);
  });

  it('filtra por slug (minúsculas, contrato) o por id y el total sigue al filtro', async () => {
    const porSlug = await get('/marketplace/products?categoria=frutas').expect(200);
    expect((porSlug.body as Pagina).total).toBe(7);
    const porId = await get(`/marketplace/products?categoryId=${verduras.id}`).expect(200);
    expect((porId.body as Pagina).total).toBe(2);
    await get('/marketplace/products?categoria=FRUTAS').expect(400);
    const ninguna = await get('/marketplace/products?categoria=no-existe').expect(200);
    expect((ninguna.body as Pagina).items).toEqual([]);
    expect((ninguna.body as Pagina).total).toBe(0);
  });

  it.each([
    ['precio_asc', (a: Item, b: Item) => a.priceCents - b.priceCents],
    ['precio_desc', (a: Item, b: Item) => b.priceCents - a.priceCents],
    ['nombre', (a: Item, b: Item) => a.name.localeCompare(b.name, 'es')],
  ])(
    'orden %s: el recorrido con cursor es completo, sin repetidos y bien ordenado',
    async (orden, cmp) => {
      const todos = await recorrer(`categoria=frutas&orden=${orden}`);
      expect(todos).toHaveLength(7);
      expect(new Set(todos.map((p) => p.id)).size).toBe(7);
      const esperado = [...todos].sort(cmp);
      expect(todos.map((p) => (orden === 'nombre' ? p.name : p.priceCents))).toEqual(
        esperado.map((p) => (orden === 'nombre' ? p.name : p.priceCents)),
      );
    },
  );

  it('orden recientes: recorre todo sin repetir', async () => {
    const todos = await recorrer('orden=recientes');
    expect(todos).toHaveLength(9);
    expect(new Set(todos.map((p) => p.id)).size).toBe(9);
  });

  it('un cursor emitido con un orden no vale con otro (400)', async () => {
    const res = await get('/marketplace/products?orden=precio_asc&limit=2').expect(200);
    const cursor = (res.body as Pagina).nextCursor!;
    await get(
      `/marketplace/products?orden=precio_desc&limit=2&after=${encodeURIComponent(cursor)}`,
    ).expect(400);
  });

  it('parámetros inválidos responden 400', async () => {
    await get('/marketplace/products?orden=al-azar').expect(400);
    await get('/marketplace/products?limit=51').expect(400);
    await get('/marketplace/products?categoryId=no-es-uuid').expect(400);
    await get('/marketplace/products?after=basura').expect(400);
  });

  it('la respuesta repetida con otro orden de parámetros sale de la misma caché', async () => {
    const a = await get('/marketplace/products?orden=precio_asc&categoria=frutas&limit=3').expect(
      200,
    );
    const b = await get('/marketplace/products?limit=3&categoria=frutas&orden=precio_asc').expect(
      200,
    );
    expect(b.body).toEqual(a.body);
  });
});

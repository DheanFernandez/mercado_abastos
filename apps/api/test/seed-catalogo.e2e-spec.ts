import {
  CATEGORIAS_SEMILLA,
  PRODUCTOS_SEMILLA,
  sembrarCatalogo,
} from '../src/scripts/sembrar-catalogo.js';
import { sembrarMercado } from '../src/scripts/sembrar-mercado.js';
import { crearUsuario, huellaDelSistema } from './setup/fixtures.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// T047: semilla del catálogo local (pnpm dev:seed-catalog). La protección "solo BD local" es la misma
// `exigirBdLocal` de las otras semillas; aquí se prueba el contenido y la idempotencia.

describe('semilla del catálogo local (dev:seed-catalog)', () => {
  let t: AppPrueba;
  let emailAdmin: string;
  const salida: string[] = [];
  const sembrar = () => sembrarCatalogo(t.app, { emailAdmin, salida: (l) => salida.push(l) });

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    emailAdmin = (await crearUsuario(t, { rol: 'ADMIN' })).email;
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('T047 sin un admin activo falla sin crear nada', async () => {
    const antes = await huellaDelSistema(t);
    await expect(
      sembrarCatalogo(t.app, { emailAdmin: 'nadie@mercado.local', salida: () => {} }),
    ).rejects.toThrow(/dev:seed-admin/);
    expect(await huellaDelSistema(t)).toBe(antes);
  });

  it('T047 sin el mercado sembrado falla con la indicación de ejecutar dev:seed-market y no crea productos', async () => {
    await expect(sembrar()).rejects.toThrow(/dev:seed-market/);
    expect(await t.sql`select 1 from products`).toHaveLength(0);
    expect(await t.sql`select 1 from categories`).toHaveLength(0);
  });

  it(
    'T047 crea 4 categorías y 10 productos realistas en FRU-01 y FRU-02, con su stock y auditoría',
    { timeout: 120_000 },
    async () => {
      await sembrarMercado(t.app, { emailAdmin, salida: () => {} });
      const r = await sembrar();
      expect(r).toEqual({ categoriasCreadas: 4, productosCreados: 10, totalProductos: 10 });

      const categorias = await t.sql<{ name: string }[]>`select name from categories order by name`;
      expect(categorias.map((c) => c.name).sort()).toEqual([...CATEGORIAS_SEMILLA].sort());

      const filas = await t.sql<
        { code: string; name: string; sale_mode: string; price_cents: number; stock: string }[]
      >`
      select s.code, p.name, p.sale_mode, p.price_cents, p.stock
      from products p join stalls s on s.id = p.stall_id order by s.code, p.name`;
      expect(filas).toHaveLength(10);
      expect(filas.filter((f) => f.code === 'FRU-01')).toHaveLength(5);
      expect(filas.filter((f) => f.code === 'FRU-02')).toHaveLength(5);
      expect(filas.find((f) => f.name === 'Plátano de seda')).toEqual({
        code: 'FRU-01',
        name: 'Plátano de seda',
        sale_mode: 'POR_KILO',
        price_cents: 350,
        stock: '40.000',
      });
      expect(filas.find((f) => f.name === 'Palta fuerte')).toMatchObject({
        sale_mode: 'POR_UNIDAD',
        stock: '60.000',
      });
      for (const f of filas) {
        expect(f.price_cents).toBeGreaterThan(0);
        if (f.sale_mode === 'POR_UNIDAD') expect(Number(f.stock) % 1).toBe(0);
      }
      expect(Object.values(PRODUCTOS_SEMILLA).flat()).toHaveLength(10);

      // Pasó por los casos de uso: cada producto y categoría quedó auditado (audit_log no se vacía entre
      // pruebas, así que se cuentan solo los registros de las filas actuales).
      const [{ n: productos }] = await t.sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where action = 'PRODUCTO_CREADO'
        and entity_id in (select id::text from products)`;
      const [{ n: cats }] = await t.sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where action = 'CATEGORIA_CREADA'
        and entity_id in (select id::text from categories)`;
      expect([productos, cats]).toEqual([10, 4]);
    },
  );

  it('T047 es idempotente: una segunda ejecución no cambia nada ni audita', async () => {
    const antes = await huellaDelSistema(t);
    const [{ n: auditoriaAntes }] = await t.sql<
      { n: number }[]
    >`select count(*)::int as n from audit_log`;
    const r = await sembrar();
    expect(r).toEqual({ categoriasCreadas: 0, productosCreados: 0, totalProductos: 10 });
    expect(await huellaDelSistema(t)).toBe(antes);
    const [{ n: auditoriaDespues }] = await t.sql<
      { n: number }[]
    >`select count(*)::int as n from audit_log`;
    expect(auditoriaDespues).toBe(auditoriaAntes);
  });

  it('T047 no deshace lo modificado a mano: un producto renombrado se vuelve a crear solo si falta el original', async () => {
    await t.sql`update products set price_cents = 999 where name = 'Papaya'`;
    await sembrar();
    const [papaya] = await t.sql<
      { price_cents: number }[]
    >`select price_cents from products where name = 'Papaya'`;
    expect(papaya?.price_cents).toBe(999);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { exigirBdLocal } from '../src/scripts/entorno-local.js';
import { sembrarCatalogo } from '../src/scripts/sembrar-catalogo.js';
import { sembrarMercado } from '../src/scripts/sembrar-mercado.js';
import {
  CONTRASENA_CLIENTE_LOCAL,
  EMAIL_CLIENTE_LOCAL,
  PRODUCTOS_ABARROTES_SEMILLA,
  sembrarPedidos,
  sembrarVolumen,
} from '../src/scripts/sembrar-pedidos.js';
import { crearUsuario, huellaDelSistema } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { API } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// T054/T055/T055a: semilla de pedidos (pnpm dev:seed-orders) y medición de SC-007.

describe('semilla de pedidos local (dev:seed-orders)', () => {
  let t: AppPrueba;
  let emailAdmin: string;
  const salida: string[] = [];
  const sembrar = () => sembrarPedidos(t.app, { emailAdmin, salida: (l) => salida.push(l) });

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    emailAdmin = (await crearUsuario(t, { rol: 'ADMIN' })).email;
  });
  afterAll(async () => {
    await t.cerrar();
  });

  it('T054 sin un admin activo falla sin crear nada', async () => {
    const antes = await huellaDelSistema(t);
    await expect(
      sembrarPedidos(t.app, { emailAdmin: 'nadie@mercado.local', salida: () => {} }),
    ).rejects.toThrow(/dev:seed-admin/);
    expect(await huellaDelSistema(t)).toBe(antes);
  });

  it('T054 sin el mercado o el catálogo sembrados falla indicando qué ejecutar antes y no crea el cliente', async () => {
    await expect(sembrar()).rejects.toThrow(/dev:seed-market/);
    expect(await t.sql`select 1 from users where email = ${EMAIL_CLIENTE_LOCAL}`).toHaveLength(0);
    await sembrarMercado(t.app, { emailAdmin, salida: () => {} });
    await expect(sembrar()).rejects.toThrow(/dev:seed-catalog/);
    expect(await t.sql`select 1 from users where email = ${EMAIL_CLIENTE_LOCAL}`).toHaveLength(0);
  });

  it(
    'T054 crea el cliente de demostración (que puede iniciar sesión), repone el stock agotado de FRU-01 y FRU-02 y añade productos de un segundo comerciante',
    { timeout: 120_000 },
    async () => {
      await sembrarCatalogo(t.app, { emailAdmin, salida: () => {} });
      await t.sql`update products set stock = 0 where name in ('Plátano de seda', 'Palta fuerte')`;

      const r = await sembrar();
      expect(r).toEqual({
        clienteCreado: true,
        stockRepuesto: 2,
        productosCreados: PRODUCTOS_ABARROTES_SEMILLA.length,
      });

      const stock = await t.sql<{ name: string; stock: string }[]>`
        select name, stock from products where name in ('Plátano de seda', 'Palta fuerte') order by name`;
      expect(stock).toEqual([
        { name: 'Palta fuerte', stock: '60.000' },
        { name: 'Plátano de seda', stock: '40.000' },
      ]);

      // Los productos de ABA-01 son de un comerciante distinto al de FRU-02.
      const duenos = await t.sql<{ code: string; email: string }[]>`
        select s.code, u.email from stalls s join users u on u.id = s.merchant_id
         where s.code in ('FRU-02', 'ABA-01') order by s.code`;
      expect(new Set(duenos.map((d) => d.email)).size).toBe(2);
      const [{ n }] = await t.sql<{ n: number }[]>`
        select count(*)::int as n from products p join stalls s on s.id = p.stall_id where s.code = 'ABA-01'`;
      expect(n).toBe(PRODUCTOS_ABARROTES_SEMILLA.length);

      // El cliente entra con la contraseña local y su rol es CLIENTE.
      const login = await request(t.http)
        .post(`${API}/auth/login`)
        .set(desdeIp(ipAleatoria()))
        .send({ email: EMAIL_CLIENTE_LOCAL, password: CONTRASENA_CLIENTE_LOCAL })
        .expect(200);
      expect(login.body.user.role).toBe('CLIENTE');
    },
  );

  it('T054 es idempotente: una segunda ejecución no cambia nada ni audita, y no pisa el stock modificado a mano', async () => {
    await t.sql`update products set stock = 7 where name = 'Papaya'`;
    const antes = await huellaDelSistema(t);
    const [{ n: auditoriaAntes }] = await t.sql<
      { n: number }[]
    >`select count(*)::int as n from audit_log`;
    const r = await sembrar();
    expect(r).toEqual({ clienteCreado: false, stockRepuesto: 0, productosCreados: 0 });
    expect(await huellaDelSistema(t)).toBe(antes);
    const [{ n: auditoriaDespues }] = await t.sql<
      { n: number }[]
    >`select count(*)::int as n from audit_log`;
    expect(auditoriaDespues).toBe(auditoriaAntes);
    const [papaya] = await t.sql<
      { stock: string }[]
    >`select stock from products where name = 'Papaya'`;
    expect(papaya!.stock).toBe('7.000');
  });

  describe('protección: solo BD local', () => {
    const original = process.env.DATABASE_URL;
    afterEach(() => {
      process.env.DATABASE_URL = original;
      vi.restoreAllMocks();
    });

    it('T054 se niega a ejecutarse si DATABASE_URL no es local (nunca llega a Supabase)', () => {
      process.env.DATABASE_URL = 'postgresql://u:p@db.ejemplo.supabase.co:5432/postgres';
      const salir = vi.spyOn(process, 'exit').mockImplementation((() => {
        throw new Error('process.exit');
      }) as never);
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(() => exigirBdLocal('dev:seed-orders')).toThrow('process.exit');
      expect(salir).toHaveBeenCalledWith(1);
      expect(String(error.mock.calls[0]?.[0])).toContain('dev:seed-orders');
      expect(String(error.mock.calls[0]?.[0])).not.toContain('supabase.co'); // no imprime la cadena
    });
  });

  it(
    'SC-007 con ~200 puestos y ~5 000 productos, los listados y la búsqueda global responden en menos de 2 s',
    { timeout: 180_000 },
    async () => {
      const v = await sembrarVolumen(t.sql, { puestos: 200, productos: 5000 });
      expect(v.puestosVisibles).toBeGreaterThanOrEqual(150);
      expect(v.productosTotales).toBeGreaterThanOrEqual(5000);
      const [{ n: segunda }] = await t.sql<
        { n: number }[]
      >`select count(*)::int as n from products`;
      await sembrarVolumen(t.sql, { puestos: 200, productos: 5000 }); // idempotente
      const [{ n: tercera }] = await t.sql<
        { n: number }[]
      >`select count(*)::int as n from products`;
      expect(tercera).toBe(segunda);
      await t.sql`analyze products`;

      const [tienda] = await t.sql<{ stall_id: string }[]>`
        select stall_id from v_puestos_publicos order by stall_id limit 1`;
      const [categoria] = await t.sql<{ id: string }[]>`select id from categories limit 1`;
      const consultas: [string, string][] = [
        ['listado de tiendas', '/marketplace/stores'],
        ['productos de una tienda', `/marketplace/stores/${tienda!.stall_id}/products`],
        ['categorías', '/marketplace/categories'],
        ['búsqueda global sin filtro', '/marketplace/products?limit=50'],
        ['búsqueda global "platano"', '/marketplace/products?q=platano&limit=50'],
        [
          'búsqueda global "PLÁTANO" (con tilde)',
          `/marketplace/products?q=${encodeURIComponent('PLÁTANO')}`,
        ],
        ['búsqueda con categoría', `/marketplace/products?q=tomate&categoryId=${categoria!.id}`],
      ];
      const medidas: string[] = [];
      for (const [nombre, ruta] of consultas) {
        const t0 = performance.now();
        const res = await request(t.http)
          .get(`${API}${ruta}`)
          .set(desdeIp(ipAleatoria()))
          .expect(200);
        const ms = Math.round(performance.now() - t0);
        medidas.push(`${nombre}: ${ms} ms`);
        expect(ms, nombre).toBeLessThan(2000);
        expect(res.body).toBeDefined();
      }
      // Cifras para docs/evidencias/005.md.
      console.info(
        `[SC-007] ${v.puestosVisibles} puestos, ${v.productosTotales} productos → ${medidas.join('; ')}`,
      );
    },
  );
});

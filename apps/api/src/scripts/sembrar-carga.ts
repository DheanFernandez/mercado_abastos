import type { Sql } from 'postgres';
import { sembrarVolumen } from './sembrar-pedidos.js';

// Datos de las pruebas de carga (tests/load). Solo para una BD LOCAL: la usa `seed-carga-local.ts`, que
// exige DATABASE_URL local. Completa lo que dejan `dev:seed-*` hasta ~20 puestos visibles y ~300
// productos activos con nombres y precios de mercado de abastos. Escribe por SQL (no audita ni pasa por
// los casos de uso): son datos de medición. Idempotente: no duplica productos ni puestos.

interface ProductoBase {
  nombre: string;
  categoria: 'Frutas' | 'Verduras' | 'Tubérculos' | 'Abarrotes';
  modo: 'POR_KILO' | 'POR_UNIDAD';
  presentacion: string;
  precioCentimos: number;
}

const kg = (nombre: string, categoria: ProductoBase['categoria'], precioCentimos: number) =>
  ({ nombre, categoria, modo: 'POR_KILO', presentacion: 'kg', precioCentimos }) as const;
const un = (
  nombre: string,
  categoria: ProductoBase['categoria'],
  presentacion: string,
  precioCentimos: number,
) => ({ nombre, categoria, modo: 'POR_UNIDAD', presentacion, precioCentimos }) as const;

export const PRODUCTOS_BASE_CARGA: readonly ProductoBase[] = [
  kg('Plátano de seda', 'Frutas', 350),
  kg('Plátano de isla', 'Frutas', 300),
  kg('Manzana delicia', 'Frutas', 650),
  kg('Naranja de jugo', 'Frutas', 280),
  kg('Mandarina', 'Frutas', 420),
  kg('Uva red globe', 'Frutas', 900),
  kg('Palta fuerte', 'Frutas', 1100),
  kg('Papaya', 'Frutas', 550),
  kg('Piña', 'Frutas', 400),
  kg('Sandía', 'Frutas', 250),
  kg('Mango Kent', 'Frutas', 700),
  kg('Fresa', 'Frutas', 1200),
  kg('Limón sutil', 'Frutas', 480),
  kg('Maracuyá', 'Frutas', 800),
  kg('Chirimoya', 'Frutas', 950),
  kg('Cebolla roja', 'Verduras', 220),
  kg('Cebolla china', 'Verduras', 300),
  kg('Tomate', 'Verduras', 320),
  kg('Zanahoria', 'Verduras', 180),
  kg('Zapallo macre', 'Verduras', 200),
  kg('Choclo', 'Verduras', 260),
  kg('Pimiento', 'Verduras', 500),
  kg('Ají amarillo', 'Verduras', 650),
  kg('Brócoli', 'Verduras', 450),
  kg('Coliflor', 'Verduras', 400),
  kg('Espinaca', 'Verduras', 350),
  kg('Vainita', 'Verduras', 480),
  kg('Pepinillo', 'Verduras', 300),
  un('Lechuga americana', 'Verduras', 'unidad', 200),
  un('Culantro', 'Verduras', 'atado', 100),
  un('Perejil', 'Verduras', 'atado', 100),
  un('Apio', 'Verduras', 'atado', 150),
  un('Ajos', 'Verduras', 'cabeza', 80),
  kg('Papa blanca', 'Tubérculos', 150),
  kg('Papa amarilla', 'Tubérculos', 280),
  kg('Papa huayro', 'Tubérculos', 250),
  kg('Camote amarillo', 'Tubérculos', 200),
  kg('Yuca', 'Tubérculos', 220),
  kg('Olluco', 'Tubérculos', 400),
  kg('Oca', 'Tubérculos', 380),
  kg('Betarraga', 'Tubérculos', 200),
  kg('Rabanito', 'Tubérculos', 250),
  kg('Arroz extra', 'Abarrotes', 420),
  kg('Azúcar rubia', 'Abarrotes', 380),
  kg('Lenteja', 'Abarrotes', 700),
  kg('Frejol canario', 'Abarrotes', 850),
  kg('Garbanzo', 'Abarrotes', 900),
  kg('Harina de trigo', 'Abarrotes', 380),
  kg('Quinua', 'Abarrotes', 1000),
  kg('Maíz morado', 'Abarrotes', 600),
  un('Aceite vegetal', 'Abarrotes', 'botella 1 L', 950),
  un('Huevos', 'Abarrotes', 'cubeta 30', 1800),
  un('Fideos tallarín', 'Abarrotes', 'bolsa 500 g', 280),
  un('Leche evaporada', 'Abarrotes', 'lata', 480),
  un('Atún en conserva', 'Abarrotes', 'lata', 520),
  un('Sal de mesa', 'Abarrotes', 'bolsa 1 kg', 150),
  un('Avena', 'Abarrotes', 'bolsa 500 g', 320),
  un('Pan de molde', 'Abarrotes', 'bolsa', 700),
  un('Queso fresco', 'Abarrotes', 'unidad', 1200),
  un('Mantequilla', 'Abarrotes', 'barra', 650),
];

export interface OpcionesCarga {
  puestos: number;
  productos: number;
}

export interface ResumenCarga {
  puestosVisibles: number;
  productosActivos: number;
  productosNuevos: number;
}

export async function sembrarCarga(sql: Sql, opciones: OpcionesCarga): Promise<ResumenCarga> {
  const [{ n: visiblesAntes }] = await sql<{ n: number }[]>`
    select count(*)::int as n from v_puestos_publicos`;
  // Activa los puestos que falten (con comerciantes de medición, sin acceso) hasta llegar al objetivo.
  if (visiblesAntes < opciones.puestos) {
    await sembrarVolumen(sql, { puestos: opciones.puestos - visiblesAntes, productos: 0 });
  }
  const puestos = await sql<{ stall_id: string }[]>`
    select stall_id from v_puestos_publicos order by stall_id`;
  const categorias = await sql<{ id: string; name: string }[]>`select id, name from categories`;
  const idCategoria = new Map(categorias.map((c) => [c.name.toLowerCase(), c.id]));

  const [{ n: activosAntes }] = await sql<{ n: number }[]>`
    select count(*)::int as n from products where status = 'ACTIVO'`;
  const porPuesto = Math.ceil(Math.max(0, opciones.productos - activosAntes) / puestos.length);
  const filas: Record<string, string | number>[] = [];
  puestos.forEach((puesto, i) => {
    for (let k = 0; k < porPuesto; k++) {
      const base = PRODUCTOS_BASE_CARGA[(i * 7 + k) % PRODUCTOS_BASE_CARGA.length];
      const categoriaId = idCategoria.get(base.categoria.toLowerCase());
      if (!categoriaId) continue; // falta `dev:seed-catalog`
      // Precio con pequeña variación por puesto (±0,20 S/), siempre positivo.
      const precio = Math.max(50, base.precioCentimos + (((i * 13 + k * 7) % 41) - 20));
      filas.push({
        stall_id: puesto.stall_id,
        category_id: categoriaId,
        name: base.nombre,
        description: `${base.nombre} fresco del día, seleccionado en el puesto.`,
        sale_mode: base.modo,
        presentation: base.presentacion,
        price_cents: precio,
        stock: base.modo === 'POR_KILO' ? '60.000' : '120',
      });
    }
  });
  const antes = activosAntes;
  for (let desde = 0; desde < filas.length; desde += 200) {
    const lote = filas.slice(desde, desde + 200);
    await sql`
      insert into products ${sql(lote, 'stall_id', 'category_id', 'name', 'description', 'sale_mode', 'presentation', 'price_cents', 'stock')}
      on conflict do nothing`;
  }
  const [{ n: activosDespues }] = await sql<{ n: number }[]>`
    select count(*)::int as n from products where status = 'ACTIVO'`;
  return {
    puestosVisibles: puestos.length,
    productosActivos: activosDespues,
    productosNuevos: activosDespues - antes,
  };
}

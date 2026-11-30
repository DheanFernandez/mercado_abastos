/**
 * Carga ~30 productos de mercado de demostración usando SOLO endpoints existentes de la API:
 * login de comerciante, categorías públicas, mis puestos, listar/crear producto y subida de foto.
 * Idempotente: si ya existe un producto con el mismo nombre en el puesto, no lo duplica.
 * No se ejecuta solo contra producción; ver docs/seed-demo.md.
 *
 * Uso (Node 24, sin dependencias):
 *   $env:API_URL = 'http://127.0.0.1:4000/api/v1'
 *   $env:COMERCIANTE_EMAILS = 'comerciante1@mercado.local,comerciante2@mercado.local,comerciante4@mercado.local'
 *   $env:COMERCIANTE_PASSWORD = 'comerciante-local-123'
 *   node scripts/seed-demo.ts
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

type Modo = 'POR_UNIDAD' | 'POR_KILO';
interface ProductoDemo {
  puesto: string;
  nombre: string;
  categoria: string;
  modo: Modo;
  presentacion: string;
  /** Precio en soles; se envía en céntimos. */
  precio: number;
  stock: string;
  foto: string;
}

const P = (
  puesto: string,
  nombre: string,
  categoria: string,
  modo: Modo,
  precio: number,
  stock: string,
  foto: string,
  presentacion = modo === 'POR_KILO' ? 'kg' : 'unidad',
): ProductoDemo => ({ puesto, nombre, categoria, modo, presentacion, precio, stock, foto });

// Puestos demo activos (spec 001): FRU-01/FRU-02 (comerciante2), CAR-01 (comerciante1),
// ABA-01 y LAC-01 (comerciante4). VER-01 está suspendido, por eso las verduras van en FRU-02.
export const PRODUCTOS: readonly ProductoDemo[] = [
  P('FRU-01', 'Manzana roja', 'Frutas', 'POR_KILO', 6.5, '40.000', 'manzana-roja'),
  P('FRU-01', 'Sandía', 'Frutas', 'POR_KILO', 2.8, '120.000', 'sandia'),
  P('FRU-01', 'Maracuyá', 'Frutas', 'POR_KILO', 7.5, '22.000', 'maracuya'),
  P('FRU-01', 'Pera de agua', 'Frutas', 'POR_KILO', 5.5, '30.000', 'pera'),
  P('FRU-01', 'Durazno', 'Frutas', 'POR_KILO', 6.8, '26.000', 'durazno'),
  P('FRU-02', 'Melón', 'Frutas', 'POR_KILO', 4.5, '45.000', 'melon'),
  P('FRU-02', 'Kiwi', 'Frutas', 'POR_KILO', 12, '15.000', 'kiwi'),
  P('FRU-02', 'Arándanos', 'Frutas', 'POR_UNIDAD', 9.5, '40', 'arandanos', 'bandeja 250 g'),
  P('FRU-02', 'Tomate', 'Verduras', 'POR_KILO', 3.8, '60.000', 'tomate'),
  P('FRU-02', 'Cebolla roja', 'Verduras', 'POR_KILO', 2.9, '80.000', 'cebolla-roja'),
  P('FRU-02', 'Zanahoria', 'Verduras', 'POR_KILO', 2.5, '70.000', 'zanahoria'),
  P('FRU-02', 'Lechuga', 'Verduras', 'POR_UNIDAD', 2, '50', 'lechuga'),
  P('FRU-02', 'Brócoli', 'Verduras', 'POR_UNIDAD', 3.5, '35', 'brocoli'),
  P('FRU-02', 'Ají amarillo', 'Verduras', 'POR_KILO', 6, '18.000', 'aji-amarillo'),
  P('CAR-01', 'Pechuga de pollo', 'Carnes', 'POR_KILO', 18.5, '35.000', 'pechuga-pollo'),
  P('CAR-01', 'Pierna de pollo', 'Carnes', 'POR_KILO', 12.5, '30.000', 'pierna-pollo'),
  P('CAR-01', 'Carne molida de res', 'Carnes', 'POR_KILO', 28, '25.000', 'carne-molida'),
  P('CAR-01', 'Lomo fino', 'Carnes', 'POR_KILO', 42, '12.000', 'lomo-fino'),
  P('CAR-01', 'Chuleta de cerdo', 'Carnes', 'POR_KILO', 21, '20.000', 'chuleta-cerdo'),
  P('ABA-01', 'Papa blanca', 'Tubérculos', 'POR_KILO', 2.2, '150.000', 'papa'),
  P('ABA-01', 'Camote', 'Tubérculos', 'POR_KILO', 2.6, '60.000', 'camote'),
  P('ABA-01', 'Lentejas', 'Abarrotes', 'POR_KILO', 7.5, '50.000', 'lentejas'),
  P('ABA-01', 'Fideos tallarín', 'Abarrotes', 'POR_UNIDAD', 3.8, '90', 'fideos', 'paquete 500 g'),
  P('ABA-01', 'Avena en hojuelas', 'Abarrotes', 'POR_KILO', 5.9, '40.000', 'avena'),
  P('ABA-01', 'Frijol canario', 'Abarrotes', 'POR_KILO', 9.5, '45.000', 'frijol'),
  P('ABA-01', 'Huevos', 'Abarrotes', 'POR_UNIDAD', 10.5, '70', 'huevos', 'docena'),
  P('LAC-01', 'Leche entera', 'Lácteos', 'POR_UNIDAD', 4.9, '80', 'leche', 'litro'),
  P('LAC-01', 'Queso fresco', 'Lácteos', 'POR_KILO', 24, '20.000', 'queso-fresco'),
  P('LAC-01', 'Yogurt natural', 'Lácteos', 'POR_UNIDAD', 6.5, '60', 'yogurt', 'litro'),
  P('LAC-01', 'Mantequilla', 'Lácteos', 'POR_UNIDAD', 8.5, '45', 'mantequilla', 'barra 200 g'),
];

const API_URL = (process.env.API_URL ?? '').replace(/\/+$/, '');
const EMAILS = (process.env.COMERCIANTE_EMAILS ?? process.env.COMERCIANTE_EMAIL ?? '')
  .split(',')
  .map((e) => e.trim())
  .filter(Boolean);
const PASSWORD = process.env.COMERCIANTE_PASSWORD ?? '';
const DIR_FOTOS = path.resolve(import.meta.dirname, '../apps/web/public/productos');

async function api<T>(ruta: string, opciones: RequestInit = {}, token?: string): Promise<T> {
  const respuesta = await fetch(`${API_URL}${ruta}`, {
    ...opciones,
    headers: {
      ...(opciones.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const texto = await respuesta.text();
  if (!respuesta.ok) {
    throw new Error(
      `${opciones.method ?? 'GET'} ${ruta} → ${respuesta.status} ${texto.slice(0, 200)}`,
    );
  }
  return (texto ? JSON.parse(texto) : undefined) as T;
}

/** Foto por el mecanismo del sistema: URL firmada de Storage + confirmación de la ruta. */
async function subirFoto(stallId: string, productId: string, archivo: string, token: string) {
  const bytes = await readFile(path.join(DIR_FOTOS, `${archivo}.jpg`));
  const base = `/me/stalls/${stallId}/products/${productId}/images`;
  const permiso = await api<{ uploadUrl: string; path: string }>(
    `${base}/upload-url`,
    {
      method: 'POST',
      body: JSON.stringify({ contentType: 'image/jpeg', sizeBytes: bytes.length }),
    },
    token,
  );
  const formulario = new FormData();
  formulario.append('cacheControl', '3600');
  formulario.append('', new Blob([bytes], { type: 'image/jpeg' }));
  const subida = await fetch(permiso.uploadUrl, { method: 'PUT', body: formulario });
  if (!subida.ok) throw new Error(`Subida a Storage → ${subida.status}`);
  await api(base, { method: 'POST', body: JSON.stringify({ path: permiso.path }) }, token);
}

async function main() {
  if (!API_URL || EMAILS.length === 0 || !PASSWORD) {
    console.error(
      'Faltan variables: API_URL, COMERCIANTE_EMAILS y COMERCIANTE_PASSWORD (ver docs/seed-demo.md).',
    );
    process.exit(1);
  }
  const resumen = { creados: 0, existentes: 0, sinCategoria: new Set<string>(), sinFoto: 0 };
  const atendidos = new Set<string>();

  for (const email of EMAILS) {
    const sesion = await api<{ accessToken: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    const token = sesion.accessToken;
    // El comerciante ve las categorías activas (GET /categories).
    const categorias = await api<{ id: string; name: string }[]>('/categories', {}, token);
    const idCategoria = new Map(categorias.map((c) => [c.name.toLowerCase(), c.id]));
    const puestos = await api<{ id: string; code: string }[]>('/me/stalls', {}, token);
    for (const puesto of puestos) {
      const lista = PRODUCTOS.filter((p) => p.puesto === puesto.code);
      if (lista.length === 0) continue;
      atendidos.add(puesto.code);
      const existentes = await api<{ name: string }[]>(
        `/me/stalls/${puesto.id}/products`,
        {},
        token,
      );
      const nombres = new Set(existentes.map((p) => p.name.toLowerCase()));
      for (const p of lista) {
        if (nombres.has(p.nombre.toLowerCase())) {
          resumen.existentes++;
          continue;
        }
        const categoryId = idCategoria.get(p.categoria.toLowerCase());
        if (!categoryId) {
          resumen.sinCategoria.add(p.categoria);
          continue;
        }
        const creado = await api<{ id: string }>(
          `/me/stalls/${puesto.id}/products`,
          {
            method: 'POST',
            body: JSON.stringify({
              name: p.nombre,
              categoryId,
              saleMode: p.modo,
              presentation: p.presentacion,
              priceCents: Math.round(p.precio * 100),
              stock: p.stock,
            }),
          },
          token,
        );
        resumen.creados++;
        try {
          await subirFoto(puesto.id, creado.id, p.foto, token);
        } catch (error) {
          resumen.sinFoto++;
          console.warn(
            `  Sin foto para ${p.nombre}: ${error instanceof Error ? error.message : error}`,
          );
        }
        console.log(`  + ${puesto.code} ${p.nombre}`);
      }
    }
  }

  const faltan = [...new Set(PRODUCTOS.map((p) => p.puesto))].filter((c) => !atendidos.has(c));
  console.log(
    `Creados: ${resumen.creados}. Ya existían: ${resumen.existentes}. Sin foto: ${resumen.sinFoto}.`,
  );
  if (resumen.sinCategoria.size > 0) {
    console.warn(
      `Categorías inexistentes (créalas como admin y repite): ${[...resumen.sinCategoria].join(', ')}.`,
    );
  }
  if (faltan.length > 0) {
    console.warn(`Puestos sin atender (ninguna de las cuentas los tiene): ${faltan.join(', ')}.`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

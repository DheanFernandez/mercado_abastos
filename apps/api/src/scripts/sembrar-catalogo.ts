import type { INestApplicationContext } from '@nestjs/common';
import { Rol } from '@mercado/shared';
import type { ContextoPeticion } from '../common/contexto.js';
import {
  CrearCategoriaUseCase,
  ListarCategoriasUseCase,
} from '../modules/catalog/application/categorias/categorias.use-cases.js';
import {
  CrearProductoUseCase,
  ListarProductosUseCase,
} from '../modules/catalog/application/productos/productos.use-cases.js';
import {
  USUARIOS_REPOSITORY,
  type UsuariosRepository,
} from '../modules/auth/application/ports/usuarios.repository.js';
import type { Actor } from '../modules/catalog/application/auditar.js';
import { VerPlanoUseCase } from '../modules/market/application/puestos/puestos.use-cases.js';
import { COMERCIANTES_SEMILLA } from './sembrar-mercado.js';

// Datos de demostración del catálogo para el Docker de desarrollo (spec 003, T047): 4 categorías y 10
// productos con nombres realistas en el sector Frutas (puestos FRU-01 y FRU-02, de comerciante2). Todo
// pasa por los casos de uso (reglas, RB-01 y auditoría). Requiere antes `pnpm dev:seed-admin` y
// `pnpm dev:seed-market`. Solo lo usa `seed-catalogo-local.ts`, que exige una BD local.

export const CATEGORIAS_SEMILLA = ['Frutas', 'Verduras', 'Tubérculos', 'Abarrotes'] as const;

interface ProductoSemilla {
  nombre: string;
  categoria: (typeof CATEGORIAS_SEMILLA)[number];
  modoVenta: 'POR_UNIDAD' | 'POR_KILO';
  presentacion: string;
  precioCentimos: number;
  stock: string;
}

export const PRODUCTOS_SEMILLA: Record<string, readonly ProductoSemilla[]> = {
  'FRU-01': [
    {
      nombre: 'Plátano de seda',
      categoria: 'Frutas',
      modoVenta: 'POR_KILO',
      presentacion: 'kg',
      precioCentimos: 350,
      stock: '40.000',
    },
    {
      nombre: 'Limón sutil',
      categoria: 'Frutas',
      modoVenta: 'POR_KILO',
      presentacion: 'kg',
      precioCentimos: 480,
      stock: '25.500',
    },
    {
      nombre: 'Papaya',
      categoria: 'Frutas',
      modoVenta: 'POR_KILO',
      presentacion: 'kg',
      precioCentimos: 550,
      stock: '18.250',
    },
    {
      nombre: 'Palta fuerte',
      categoria: 'Frutas',
      modoVenta: 'POR_UNIDAD',
      presentacion: 'unidad',
      precioCentimos: 150,
      stock: '60',
    },
    {
      nombre: 'Piña golden',
      categoria: 'Frutas',
      modoVenta: 'POR_UNIDAD',
      presentacion: 'unidad',
      precioCentimos: 600,
      stock: '25',
    },
  ],
  'FRU-02': [
    {
      nombre: 'Mango Kent',
      categoria: 'Frutas',
      modoVenta: 'POR_KILO',
      presentacion: 'kg',
      precioCentimos: 620,
      stock: '32.000',
    },
    {
      nombre: 'Mandarina',
      categoria: 'Frutas',
      modoVenta: 'POR_KILO',
      presentacion: 'bolsa 1 kg',
      precioCentimos: 400,
      stock: '45.000',
    },
    {
      nombre: 'Naranja de jugo',
      categoria: 'Frutas',
      modoVenta: 'POR_UNIDAD',
      presentacion: 'malla 20 unidades',
      precioCentimos: 1200,
      stock: '15',
    },
    {
      nombre: 'Uva red globe',
      categoria: 'Frutas',
      modoVenta: 'POR_KILO',
      presentacion: 'kg',
      precioCentimos: 950,
      stock: '12.750',
    },
    {
      nombre: 'Fresa',
      categoria: 'Frutas',
      modoVenta: 'POR_UNIDAD',
      presentacion: 'bandeja 500 g',
      precioCentimos: 700,
      stock: '30',
    },
  ],
};

const CTX: ContextoPeticion = { ip: null, requestId: 'seed-catalogo-local', userAgent: null };

export interface ResumenSemillaCatalogo {
  categoriasCreadas: number;
  productosCreados: number;
  totalProductos: number;
}

export interface OpcionesSemillaCatalogo {
  /** Email del admin que figura como actor de las categorías (lo crea `pnpm dev:seed-admin`). */
  emailAdmin: string;
  salida: (linea: string) => void;
}

/**
 * Idempotente: identifica categorías por nombre y productos por nombre y presentación dentro de su
 * puesto, y solo crea lo que falta; una segunda ejecución no cambia nada ni deshace lo modificado desde
 * las pantallas.
 */
export async function sembrarCatalogo(
  app: INestApplicationContext,
  opciones: OpcionesSemillaCatalogo,
): Promise<ResumenSemillaCatalogo> {
  const opcionesGet = { strict: false } as const;
  const usuarios = app.get<UsuariosRepository>(USUARIOS_REPOSITORY, opcionesGet);
  const listarCategorias = app.get(ListarCategoriasUseCase, opcionesGet);
  const crearCategoria = app.get(CrearCategoriaUseCase, opcionesGet);
  const crearProducto = app.get(CrearProductoUseCase, opcionesGet);
  const listarProductos = app.get(ListarProductosUseCase, opcionesGet);
  const verPlano = app.get(VerPlanoUseCase, opcionesGet);

  const usuarioAdmin = await usuarios.buscarPorEmail(opciones.emailAdmin);
  if (!usuarioAdmin || usuarioAdmin.rol !== Rol.ADMIN || usuarioAdmin.estado !== 'ACTIVA') {
    throw new Error(
      `No hay un admin activo con el email ${opciones.emailAdmin}. Ejecuta antes "pnpm dev:seed-admin".`,
    );
  }
  const admin: Actor = { id: usuarioAdmin.id, rol: Rol.ADMIN };
  const resumen: ResumenSemillaCatalogo = {
    categoriasCreadas: 0,
    productosCreados: 0,
    totalProductos: 0,
  };

  // Productos de FRU-01 y FRU-02, como su comerciante (RB-01 incluida).
  const dueno = COMERCIANTES_SEMILLA.find((c) => c.puestos.some((p) => p.codigo === 'FRU-01'))!;
  const usuarioDueno = await usuarios.buscarPorEmail(dueno.email);
  if (!usuarioDueno || usuarioDueno.rol !== Rol.COMERCIANTE) {
    throw new Error(
      `No existe el comerciante ${dueno.email}. Ejecuta antes "pnpm dev:seed-market".`,
    );
  }
  const comerciante: Actor = { id: usuarioDueno.id, rol: Rol.COMERCIANTE };
  const plano = (await verPlano.ejecutar({})).flatMap((s) => s.puestos);

  // Se comprueba todo antes de crear nada: si falta el mercado, no queda nada a medias.
  for (const codigo of Object.keys(PRODUCTOS_SEMILLA)) {
    const vista = plano.find((v) => v.puesto.codigo === codigo);
    if (vista?.puesto.comercianteId !== usuarioDueno.id) {
      throw new Error(
        `El puesto ${codigo} no está asociado a ${dueno.email}. Ejecuta antes "pnpm dev:seed-market".`,
      );
    }
  }

  // 1. Categorías, por nombre sin distinguir mayúsculas.
  const idCategoria = new Map(
    (await listarCategorias.ejecutar(admin)).map((c) => [c.nombre.toLowerCase(), c.id]),
  );
  for (const nombre of CATEGORIAS_SEMILLA) {
    if (idCategoria.has(nombre.toLowerCase())) continue;
    const categoria = await crearCategoria.ejecutar({ name: nombre }, admin, CTX);
    idCategoria.set(nombre.toLowerCase(), categoria.id);
    resumen.categoriasCreadas++;
  }

  for (const [codigo, productos] of Object.entries(PRODUCTOS_SEMILLA)) {
    const vista = plano.find((v) => v.puesto.codigo === codigo)!;
    if (vista.puesto.estado !== 'ACTIVO') {
      opciones.salida(`  ${codigo} no está ACTIVO: no se le añaden productos.`);
      continue;
    }
    const existentes = new Set(
      (await listarProductos.ejecutar(vista.puesto.id, {}, comerciante, CTX)).map((p) =>
        `${p.producto.nombre}|${p.producto.presentacion}`.toLowerCase(),
      ),
    );
    for (const p of productos) {
      if (existentes.has(`${p.nombre}|${p.presentacion}`.toLowerCase())) continue;
      await crearProducto.ejecutar(
        vista.puesto.id,
        {
          name: p.nombre,
          description: `Datos de demostración (${codigo}).`,
          categoryId: idCategoria.get(p.categoria.toLowerCase())!,
          saleMode: p.modoVenta,
          presentation: p.presentacion,
          priceCents: p.precioCentimos,
          stock: p.stock,
        },
        comerciante,
        CTX,
      );
      resumen.productosCreados++;
    }
    resumen.totalProductos += (
      await listarProductos.ejecutar(vista.puesto.id, {}, comerciante, CTX)
    ).length;
  }
  return resumen;
}

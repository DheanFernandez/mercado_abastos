import type { INestApplicationContext } from '@nestjs/common';
import { CreadoVia, Rol } from '@mercado/shared';
import type { Sql } from 'postgres';
import type { ContextoPeticion } from '../common/contexto.js';
import { TRANSACCIONES, type Transacciones } from '../database/transaction.js';
import {
  AUDIT_RECORDER,
  type AuditRecorder,
} from '../modules/audit/application/audit-recorder.port.js';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '../modules/auth/application/ports/password-hasher.js';
import {
  USUARIOS_REPOSITORY,
  type UsuariosRepository,
} from '../modules/auth/application/ports/usuarios.repository.js';
import type { Actor } from '../modules/catalog/application/auditar.js';
import { ListarCategoriasUseCase } from '../modules/catalog/application/categorias/categorias.use-cases.js';
import {
  CrearProductoUseCase,
  ListarProductosUseCase,
} from '../modules/catalog/application/productos/productos.use-cases.js';
import { AjustarStockUseCase } from '../modules/catalog/application/stock/ajustar-stock.use-case.js';
import { VerPlanoUseCase } from '../modules/market/application/puestos/puestos.use-cases.js';
import { PRODUCTOS_SEMILLA } from './sembrar-catalogo.js';
import { COMERCIANTES_SEMILLA } from './sembrar-mercado.js';

// Datos de demostración de los pedidos para el Docker de desarrollo (specs 005+006, T054–T055a): un cliente
// con contraseña conocida, el stock inicial de FRU-01 y FRU-02 (se repone si se agotó en una demo) y unos
// productos en ABA-01, de otro comerciante, para armar un carrito con DOS puestos de DOS comerciantes. Todo
// pasa por los casos de uso. Requiere `pnpm dev:seed-admin`, `dev:seed-market` y `dev:seed-catalog`.
// `sembrarVolumen` (opción `--volumen`) es solo para medir SC-007 y escribe por SQL; solo lo usa
// `seed-pedidos-local.ts`, que exige una BD local.

export const EMAIL_CLIENTE_LOCAL = 'cliente1@mercado.local';
export const CONTRASENA_CLIENTE_LOCAL = 'cliente-local-123';
export const MOTIVO_STOCK_INICIAL = 'Stock inicial de demostración (semilla local)';

/** Productos de ABA-01 (Abarrotes Luchito, de comerciante4): el segundo comerciante del carrito de demo. */
export const PRODUCTOS_ABARROTES_SEMILLA = [
  {
    nombre: 'Arroz extra',
    modoVenta: 'POR_KILO',
    presentacion: 'kg',
    precio: 420,
    stock: '80.000',
  },
  {
    nombre: 'Azúcar rubia',
    modoVenta: 'POR_KILO',
    presentacion: 'kg',
    precio: 380,
    stock: '60.000',
  },
  {
    nombre: 'Aceite vegetal',
    modoVenta: 'POR_UNIDAD',
    presentacion: 'botella 1 L',
    precio: 950,
    stock: '40',
  },
] as const;

const CTX: ContextoPeticion = { ip: null, requestId: 'seed-pedidos-local', userAgent: null };
const PUESTO_SEGUNDO_COMERCIANTE = 'ABA-01';

export interface ResumenSemillaPedidos {
  clienteCreado: boolean;
  stockRepuesto: number;
  productosCreados: number;
}

export interface OpcionesSemillaPedidos {
  emailAdmin: string;
  salida: (linea: string) => void;
}

/**
 * Idempotente: el cliente se identifica por email; el stock solo se repone en los productos de FRU-01 y
 * FRU-02 que están en 0 (no pisa lo que cambió una demo) y los productos de ABA-01 solo si faltan.
 */
export async function sembrarPedidos(
  app: INestApplicationContext,
  opciones: OpcionesSemillaPedidos,
): Promise<ResumenSemillaPedidos> {
  const opcionesGet = { strict: false } as const;
  const usuarios = app.get<UsuariosRepository>(USUARIOS_REPOSITORY, opcionesGet);
  const hasher = app.get<PasswordHasher>(PASSWORD_HASHER, opcionesGet);
  const auditoria = app.get<AuditRecorder>(AUDIT_RECORDER, opcionesGet);
  const transacciones = app.get<Transacciones>(TRANSACCIONES, opcionesGet);
  const verPlano = app.get(VerPlanoUseCase, opcionesGet);
  const listarCategorias = app.get(ListarCategoriasUseCase, opcionesGet);
  const listarProductos = app.get(ListarProductosUseCase, opcionesGet);
  const crearProducto = app.get(CrearProductoUseCase, opcionesGet);
  const ajustarStock = app.get(AjustarStockUseCase, opcionesGet);

  const usuarioAdmin = await usuarios.buscarPorEmail(opciones.emailAdmin);
  if (!usuarioAdmin || usuarioAdmin.rol !== Rol.ADMIN || usuarioAdmin.estado !== 'ACTIVA') {
    throw new Error(
      `No hay un admin activo con el email ${opciones.emailAdmin}. Ejecuta antes "pnpm dev:seed-admin".`,
    );
  }
  const admin: Actor = { id: usuarioAdmin.id, rol: Rol.ADMIN };

  // Se comprueba todo antes de escribir nada: si falta el mercado o el catálogo, no queda nada a medias.
  const plano = (await verPlano.ejecutar({})).flatMap((s) => s.puestos);
  const dueno = (codigo: string) => {
    const semilla = COMERCIANTES_SEMILLA.find((c) => c.puestos.some((p) => p.codigo === codigo));
    if (!semilla) throw new Error(`El puesto ${codigo} no figura en la semilla del mercado.`);
    return semilla;
  };
  const resolver = async (codigo: string) => {
    const semilla = dueno(codigo);
    const usuario = await usuarios.buscarPorEmail(semilla.email);
    const vista = plano.find((v) => v.puesto.codigo === codigo);
    if (!usuario || !vista || vista.puesto.comercianteId !== usuario.id) {
      throw new Error(
        `El puesto ${codigo} no está asociado a ${semilla.email}. Ejecuta antes "pnpm dev:seed-market".`,
      );
    }
    const actor: Actor = { id: usuario.id, rol: Rol.COMERCIANTE };
    return { puestoId: vista.puesto.id, estado: vista.puesto.estado, actor };
  };
  const frutas = await Promise.all(Object.keys(PRODUCTOS_SEMILLA).map(resolver));
  const abarrotes = await resolver(PUESTO_SEGUNDO_COMERCIANTE);
  const categoriaAbarrotes = (await listarCategorias.ejecutar(admin)).find(
    (c) => c.nombre.toLowerCase() === 'abarrotes',
  );
  if (!categoriaAbarrotes) {
    throw new Error('Falta el catálogo de demostración. Ejecuta antes "pnpm dev:seed-catalog".');
  }
  for (const f of frutas) {
    if ((await listarProductos.ejecutar(f.puestoId, {}, f.actor, CTX)).length === 0) {
      throw new Error('Faltan los productos de Frutas. Ejecuta antes "pnpm dev:seed-catalog".');
    }
  }

  const resumen: ResumenSemillaPedidos = {
    clienteCreado: false,
    stockRepuesto: 0,
    productosCreados: 0,
  };

  // 1. Cliente de demostración, ya activado como los comerciantes de la semilla.
  if (!(await usuarios.buscarPorEmail(EMAIL_CLIENTE_LOCAL))) {
    const hash = await hasher.hashear(CONTRASENA_CLIENTE_LOCAL);
    const creado = await transacciones.ejecutar(async (tx) => {
      const usuario = await usuarios.insertarSiNoExiste(
        {
          email: EMAIL_CLIENTE_LOCAL,
          nombre: 'Ana Cliente',
          telefono: '987654321',
          rol: Rol.CLIENTE,
          estado: 'ACTIVA',
          passwordHash: hash,
          // Regla de la 001: todo CLIENTE nace por AUTORREGISTRO (CHECK users_cliente_autorregistro).
          creadoVia: CreadoVia.AUTORREGISTRO,
          creadoPor: null,
          activadoEn: new Date(),
        },
        tx,
      );
      if (usuario) {
        await auditoria.registrar(
          {
            accion: 'USUARIO_CREADO',
            actorId: null,
            actorRol: null,
            entidadTipo: 'USUARIO',
            entidadId: usuario.id,
            resultado: 'OK',
            detalles: { rol: Rol.CLIENTE, via: 'seed' },
          },
          tx,
        );
      }
      return usuario;
    });
    resumen.clienteCreado = creado !== null;
  }

  // 2. Stock inicial de FRU-01 y FRU-02: se repone solo lo que está en 0.
  for (const [codigo, productos] of Object.entries(PRODUCTOS_SEMILLA)) {
    const f = frutas[Object.keys(PRODUCTOS_SEMILLA).indexOf(codigo)]!;
    if (f.estado !== 'ACTIVO') {
      opciones.salida(`  ${codigo} no está ACTIVO: no se repone su stock.`);
      continue;
    }
    const existentes = await listarProductos.ejecutar(f.puestoId, {}, f.actor, CTX);
    for (const p of productos) {
      const producto = existentes.find(
        (e) => e.producto.nombre === p.nombre && e.producto.presentacion === p.presentacion,
      );
      if (!producto || producto.producto.stockMilesimas > 0) continue;
      await ajustarStock.ejecutar(
        f.puestoId,
        producto.producto.id,
        { stock: p.stock, reason: MOTIVO_STOCK_INICIAL },
        f.actor,
        CTX,
      );
      resumen.stockRepuesto++;
    }
  }

  // 3. Productos de ABA-01 (otro comerciante), solo los que faltan.
  if (abarrotes.estado === 'ACTIVO') {
    const existentes = new Set(
      (await listarProductos.ejecutar(abarrotes.puestoId, {}, abarrotes.actor, CTX)).map((p) =>
        `${p.producto.nombre}|${p.producto.presentacion}`.toLowerCase(),
      ),
    );
    for (const p of PRODUCTOS_ABARROTES_SEMILLA) {
      if (existentes.has(`${p.nombre}|${p.presentacion}`.toLowerCase())) continue;
      await crearProducto.ejecutar(
        abarrotes.puestoId,
        {
          name: p.nombre,
          description: `Datos de demostración (${PUESTO_SEGUNDO_COMERCIANTE}).`,
          categoryId: categoriaAbarrotes.id,
          saleMode: p.modoVenta,
          presentation: p.presentacion,
          priceCents: p.precio,
          stock: p.stock,
        },
        abarrotes.actor,
        CTX,
      );
      resumen.productosCreados++;
    }
  } else {
    opciones.salida(`  ${PUESTO_SEGUNDO_COMERCIANTE} no está ACTIVO: no se le añaden productos.`);
  }
  return resumen;
}

export interface OpcionesVolumen {
  /** Cuántos puestos deben quedar visibles (ACTIVO con comerciante ACTIVA). Máximo: los que existan. */
  puestos: number;
  /** Cuántos productos activos en total (repartidos entre esos puestos). */
  productos: number;
}

export interface ResumenVolumen {
  puestosVisibles: number;
  productosTotales: number;
}

const NOMBRES_VOLUMEN = [
  'Plátano',
  'Manzana',
  'Papa blanca',
  'Cebolla roja',
  'Tomate',
  'Zanahoria',
  'Limón',
  'Palta',
  'Yuca',
  'Camote',
  'Arroz',
  'Lenteja',
  'Pollo entero',
  'Huevo',
  'Queso fresco',
];

/**
 * Solo para medir SC-007 (T055a), en una BD local: deja ~`puestos` puestos visibles y ~`productos`
 * productos. Escribe por SQL (generate_series) y NO audita ni pasa por los casos de uso: son datos de
 * medición, no de demostración. Idempotente por prefijo de nombre (`Vol `).
 */
export async function sembrarVolumen(sql: Sql, opciones: OpcionesVolumen): Promise<ResumenVolumen> {
  const comerciantes = Math.max(1, Math.ceil(opciones.puestos / 5));
  await sql`
    insert into users (email, name, phone, role, status, password_hash, created_via)
    select 'volumen-' || n || '@mercado.local', 'Comerciante Volumen ' || n, '987654321',
           'COMERCIANTE', 'ACTIVA', 'sin-acceso-solo-medicion', 'SEED'
      from generate_series(1, ${comerciantes}::int) n
    on conflict do nothing`;
  // Puestos sin comerciante pasan a ACTIVO con uno de los comerciantes de volumen (5 puestos cada uno).
  await sql`
    with libres as (
      select id, row_number() over (order by code) as n from stalls
       where merchant_id is null order by code limit ${opciones.puestos}::int
    ), pares as (
      select l.id as stall_id, u.id as user_id
        from libres l
        join (select id, row_number() over (order by email) as k from users
               where email like 'volumen-%@mercado.local') u
          on u.k = ((l.n - 1) / 5) + 1
    )
    update stalls s set merchant_id = p.user_id, status = 'ACTIVO'
      from pares p where s.id = p.stall_id`;
  await sql`
    insert into categories (name) select 'Volumen'
     where not exists (select 1 from categories where lower(name) = 'volumen')`;
  const [{ id: categoria }] = await sql<{ id: string }[]>`
    select id from categories where lower(name) = 'volumen'`;
  const visibles = await sql<{ stall_id: string }[]>`select stall_id from v_puestos_publicos`;
  if (visibles.length === 0) return { puestosVisibles: 0, productosTotales: 0 };
  const [{ n: existentes }] = await sql<{ n: number }[]>`
    select count(*)::int as n from products where name like 'Vol %'`;
  const faltan = Math.max(0, opciones.productos - existentes);
  if (faltan > 0) {
    await sql`
      insert into products (stall_id, category_id, name, description, sale_mode, presentation, price_cents, stock)
      select (array(select stall_id from v_puestos_publicos order by stall_id))[1 + (g % ${visibles.length}::int)],
             ${categoria}::uuid,
             'Vol ' || (string_to_array(${NOMBRES_VOLUMEN.join('|')}::text, '|'))[1 + (g % ${NOMBRES_VOLUMEN.length}::int)] || ' ' || (${existentes}::int + g),
             'Producto de medición de volumen.',
             case when g % 2 = 0 then 'POR_KILO' else 'POR_UNIDAD' end,
             case when g % 2 = 0 then 'kg' else 'unidad' end,
             100 + (g % 900),
             case when g % 2 = 0 then 25.5 else 40 end
        from generate_series(1, ${faltan}::int) g`;
  }
  const [{ n: total }] = await sql<{ n: number }[]>`
    select count(*)::int as n from products where status = 'ACTIVO'`;
  return { puestosVisibles: visibles.length, productosTotales: total };
}

import { randomUUID } from 'node:crypto';
import postgres, { type Sql } from 'postgres';

// Ayudas de las pruebas SQL de las specs 005+006. Preparan datos con SQL directo y llaman a las funciones
// `crear_pedido` y `cambiar_estado_subpedido` tal como lo hace la API.

export const conectar = (max = 2): Sql =>
  postgres(process.env.DATABASE_URL!, { max, onnotice: () => {} });

const corto = () => randomUUID().slice(0, 8);

export async function insertarUsuario(
  sql: Sql,
  rol: 'CLIENTE' | 'COMERCIANTE' | 'ADMIN' | 'REPARTIDOR' = 'CLIENTE',
  estado: 'ACTIVA' | 'SUSPENDIDA' = 'ACTIVA',
): Promise<string> {
  const [fila] = await sql<{ id: string }[]>`
    insert into users (email, name, phone, role, status, password_hash, created_via)
    values (${`u-${randomUUID()}@mail.com`}, ${`Persona ${corto()}`}, '987654321', ${rol}, ${estado},
            'hash-de-prueba', ${rol === 'CLIENTE' ? 'AUTORREGISTRO' : 'ADMIN'})
    returning id`;
  return fila!.id;
}

export interface PuestoSql {
  id: string;
  code: string;
  nombre: string;
  comercianteId: string;
}

/** Puesto con tienda y comerciante propios, en el estado pedido (por defecto ACTIVO). */
export async function insertarPuesto(
  sql: Sql,
  datos: { estado?: 'ACTIVO' | 'INACTIVO' | 'SUSPENDIDO'; comercianteId?: string } = {},
): Promise<PuestoSql> {
  const comercianteId = datos.comercianteId ?? (await insertarUsuario(sql, 'COMERCIANTE'));
  const [sector] = await sql<{ id: string }[]>`
    insert into sectors (name) values (${`Sector ${corto()}`}) returning id`;
  const code = `P-${corto().toUpperCase()}`;
  const [puesto] = await sql<{ id: string }[]>`
    insert into stalls (code, sector_id, number, status, merchant_id)
    values (${code}, ${sector!.id}, '1', ${datos.estado ?? 'ACTIVO'}, ${comercianteId})
    returning id`;
  const nombre = `Tienda ${code}`;
  await sql`insert into stores (stall_id, name, hours) values (${puesto!.id}, ${nombre}, ${sql.json([1, 2, 3, 4, 5, 6, 7])})`;
  return { id: puesto!.id, code, nombre, comercianteId };
}

export async function insertarCategoria(sql: Sql, nombre = `Frutas ${corto()}`): Promise<string> {
  const [fila] = await sql<{ id: string }[]>`
    insert into categories (name) values (${nombre}) returning id`;
  return fila!.id;
}

export async function insertarProducto(
  sql: Sql,
  puestoId: string,
  categoriaId: string,
  datos: Record<string, unknown> = {},
): Promise<string> {
  const fila = {
    stall_id: puestoId,
    category_id: categoriaId,
    name: `Plátano ${corto()}`,
    sale_mode: 'POR_KILO',
    presentation: 'kg',
    price_cents: 350,
    stock: '10.000',
    ...datos,
  };
  const [producto] = await sql<{ id: string }[]>`insert into products ${sql(fila)} returning id`;
  return producto!.id;
}

export interface ErrorFuncion {
  codigo: string;
  detalle: Record<string, unknown>;
}

/** Ejecuta `trabajo`; si PostgreSQL lanza una excepción de las funciones, devuelve código y detalle. */
export async function capturar<T>(trabajo: () => Promise<T>): Promise<T | ErrorFuncion> {
  try {
    return await trabajo();
  } catch (error) {
    const e = error as { message?: string; detail?: string; code?: string };
    if (e.code !== 'P0001') throw error;
    return {
      codigo: e.message ?? '',
      detalle: e.detail ? (JSON.parse(e.detail) as Record<string, unknown>) : {},
    };
  }
}

export const esError = (valor: unknown): valor is ErrorFuncion =>
  typeof valor === 'object' && valor !== null && 'codigo' in valor && 'detalle' in valor;

export interface ResultadoPedido {
  order_id: string;
  reutilizado: boolean;
}

export type ItemSql = { product_id: string; quantity: string };

export async function crearPedidoSql(
  sql: Sql,
  clienteId: string,
  items: ItemSql[],
  clave: string = randomUUID(),
  ctx: Record<string, unknown> = {},
): Promise<ResultadoPedido | ErrorFuncion> {
  return capturar(async () => {
    const [fila] = await sql<{ r: ResultadoPedido }[]>`
      select crear_pedido(${clienteId}::uuid, ${clave}::uuid, ${sql.json(items)}::jsonb,
                          ${sql.json(ctx as never)}::jsonb) as r`;
    return fila!.r;
  });
}

export interface ResultadoEstado {
  subpedido_id: string;
  estado: string;
  pedido_id: string;
}

export async function cambiarEstadoSql(
  sql: Sql,
  subpedidoId: string,
  actorId: string,
  rol: 'CLIENTE' | 'COMERCIANTE' | 'ADMIN',
  accion: string,
  motivo: string | null = null,
  pedidoId: string | null = null,
): Promise<ResultadoEstado | ErrorFuncion> {
  return capturar(async () => {
    const [fila] = await sql<{ r: ResultadoEstado }[]>`
      select cambiar_estado_subpedido(${subpedidoId}::uuid, ${actorId}::uuid, ${rol}, ${accion},
                                      ${motivo}, '{}'::jsonb, ${pedidoId}::uuid) as r`;
    return fila!.r;
  });
}

export async function stockDe(sql: Sql, productoId: string): Promise<string> {
  const [fila] = await sql<
    { stock: string }[]
  >`select stock from products where id = ${productoId}`;
  return fila!.stock;
}

export async function subpedidosDe(sql: Sql, pedidoId: string) {
  return sql<{ id: string; stall_id: string; status: string; subtotal_cents: string }[]>`
    select id, stall_id, status, subtotal_cents from sub_orders where order_id = ${pedidoId}
    order by stall_code`;
}

export async function contarFilas(sql: Sql): Promise<Record<string, number>> {
  const [fila] = await sql<Record<string, string>[]>`
    select (select count(*) from orders) as orders, (select count(*) from sub_orders) as sub_orders,
           (select count(*) from order_items) as order_items,
           (select count(*) from stock_movements) as stock_movements,
           (select count(*) from audit_log) as audit_log`;
  return Object.fromEntries(Object.entries(fila!).map(([k, v]) => [k, Number(v)]));
}

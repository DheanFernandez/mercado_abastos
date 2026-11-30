import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { crearCategoria, crearProducto, puestoDe, type ProductoCreado } from './catalogo.js';
import { sesionDe, type SesionDePrueba } from './fixtures.js';
import { API } from './mercado.js';
import type { AppPrueba } from './test-app.js';

// Ayudas de las pruebas de la API de pedidos (specs 005+006). Crean datos por la API, como lo harían el
// admin, los comerciantes y el cliente.

export interface EscenarioPedidos {
  admin: SesionDePrueba;
  cliente: SesionDePrueba;
  /** Comerciante A (puesto A) y comerciante B (puesto B). */
  a: SesionDePrueba;
  b: SesionDePrueba;
  puestoA: { id: string; code: string };
  puestoB: { id: string; code: string };
  /** Plátano (A, por kilo, 350 céntimos, stock 10) y palta (B, por unidad, 200 céntimos, stock 12). */
  platano: ProductoCreado;
  palta: ProductoCreado;
}

export async function escenarioPedidos(t: AppPrueba): Promise<EscenarioPedidos> {
  const admin = await sesionDe(t, 'ADMIN');
  const cliente = await sesionDe(t, 'CLIENTE');
  const a = await sesionDe(t, 'COMERCIANTE');
  const b = await sesionDe(t, 'COMERCIANTE');
  const puestoA = await puestoDe(t, admin, a);
  const puestoB = await puestoDe(t, admin, b);
  const frutas = await crearCategoria(t, admin);
  const platano = await crearProducto(t, a, puestoA.id, frutas.id, {
    name: 'Plátano de seda',
    priceCents: 350,
    stock: '10.000',
  });
  const palta = await crearProducto(t, b, puestoB.id, frutas.id, {
    name: 'Palta fuerte',
    saleMode: 'POR_UNIDAD',
    presentation: 'unidad',
    priceCents: 200,
    stock: '12',
  });
  return { admin, cliente, a, b, puestoA, puestoB, platano, palta };
}

/** Dirección y referencia válida para los pedidos de prueba (spec 009). */
export const DIRECCION_PRUEBA = 'Jr. Los Olivos 123, casa verde';

export interface ItemPeticion {
  productId: string;
  quantity: string;
  [extra: string]: unknown;
}

/** `POST /orders` con su Idempotency-Key (una nueva por defecto). */
export function pedir(
  t: AppPrueba,
  cliente: SesionDePrueba,
  items: ItemPeticion[],
  opciones: { clave?: string | null; cuerpoExtra?: Record<string, unknown> } = {},
) {
  const peticion = request(t.http).post(`${API}/orders`).set(cliente.auth);
  const clave = opciones.clave === undefined ? randomUUID() : opciones.clave;
  if (clave !== null) peticion.set('Idempotency-Key', clave);
  return peticion.send({ items, address: DIRECCION_PRUEBA, ...opciones.cuerpoExtra });
}

export async function stockEnBd(t: AppPrueba, productoId: string): Promise<string> {
  const [fila] = await t.sql<
    { stock: string }[]
  >`select stock from products where id = ${productoId}`;
  return fila!.stock;
}

export interface PedidoRespuesta {
  id: string;
  status: string;
  totalCents: number;
  paymentStatus: string;
  deliveryMethod: string;
  customerName?: string;
  subOrders: {
    id: string;
    orderId: string;
    stall: { stallId: string; code: string; name: string };
    status: string;
    subtotalCents: number;
    reason: string | null;
    customerName?: string;
    items: {
      productId: string;
      name: string;
      saleMode: string;
      unitPriceCents: number;
      quantity: string;
      subtotalCents: number;
    }[];
  }[];
}

/** Crea un pedido de plátano (0,5 kg) y palta (2 u) y devuelve la respuesta ya comprobada. */
export async function pedidoDeDos(t: AppPrueba, e: EscenarioPedidos): Promise<PedidoRespuesta> {
  const res = await pedir(t, e.cliente, [
    { productId: e.platano.id, quantity: '0.500' },
    { productId: e.palta.id, quantity: '2' },
  ]).expect(201);
  return res.body as PedidoRespuesta;
}

export const subpedidoDe = (pedido: PedidoRespuesta, puestoId: string) =>
  pedido.subOrders.find((s) => s.stall.stallId === puestoId)!;

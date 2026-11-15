import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  ALMACEN_IMAGENES,
  type AlmacenImagenes,
} from '../../src/common/storage/almacen-imagenes.port.js';
import { AlmacenImagenesMemoria } from '../../src/common/storage/almacen-memoria.js';
import type { SesionDePrueba } from './fixtures.js';
import { API, crearPuesto, crearSector } from './mercado.js';
import type { AppPrueba } from './test-app.js';

// Ayudas de las pruebas de la spec 003. Crean datos por la API, como lo harían el admin y el comerciante.

const sufijo = () => randomUUID().slice(0, 6);

/** El doble en memoria del almacén que usa la app de pruebas. */
export function almacenDe(t: AppPrueba): AlmacenImagenesMemoria {
  const almacen = t.app.get<AlmacenImagenes>(ALMACEN_IMAGENES);
  if (!(almacen instanceof AlmacenImagenesMemoria))
    throw new Error('El almacén de pruebas no es el doble');
  return almacen;
}

export interface CategoriaCreada {
  id: string;
  name: string;
  isActive: boolean;
}

export async function crearCategoria(
  t: AppPrueba,
  admin: SesionDePrueba,
  name = `Frutas ${sufijo()}`,
): Promise<CategoriaCreada> {
  const res = await request(t.http)
    .post(`${API}/categories`)
    .set(admin.auth)
    .send({ name })
    .expect(201);
  return res.body as CategoriaCreada;
}

/**
 * Puesto del comerciante en el estado pedido, creado y asociado por la API del admin
 * (el estado SUSPENDIDO lleva motivo).
 */
export async function puestoDe(
  t: AppPrueba,
  admin: SesionDePrueba,
  comerciante: SesionDePrueba,
  estado: 'ACTIVO' | 'INACTIVO' | 'SUSPENDIDO' = 'ACTIVO',
): Promise<{ id: string; code: string }> {
  const sector = await crearSector(t, admin);
  const puesto = await crearPuesto(t, admin, { sectorId: sector.id });
  await request(t.http)
    .put(`${API}/stalls/${puesto.id}/merchant`)
    .set(admin.auth)
    .send({ merchantId: comerciante.usuario.id })
    .expect(200);
  if (estado !== 'INACTIVO') {
    await request(t.http)
      .put(`${API}/stalls/${puesto.id}/status`)
      .set(admin.auth)
      .send({
        status: estado,
        ...(estado === 'SUSPENDIDO' && { reason: 'Reclamo grave de un cliente' }),
      })
      .expect(200);
  }
  return puesto;
}

export interface ProductoCreado {
  id: string;
  stallId: string;
  name: string;
  [clave: string]: unknown;
}

export const cuerpoProducto = (categoryId: string, datos: Record<string, unknown> = {}) => ({
  name: `Plátano de seda ${sufijo()}`,
  categoryId,
  saleMode: 'POR_KILO',
  presentation: 'kg',
  priceCents: 350,
  stock: '10.000',
  ...datos,
});

export async function crearProducto(
  t: AppPrueba,
  comerciante: SesionDePrueba,
  puestoId: string,
  categoryId: string,
  datos: Record<string, unknown> = {},
): Promise<ProductoCreado> {
  const res = await request(t.http)
    .post(`${API}/me/stalls/${puestoId}/products`)
    .set(comerciante.auth)
    .send(cuerpoProducto(categoryId, datos))
    .expect(201);
  return res.body as ProductoCreado;
}

/** Fila de `products` leída directamente de la BD. */
export async function productoEnBd(t: AppPrueba, productoId: string) {
  const [fila] = await t.sql<
    {
      id: string;
      stall_id: string;
      category_id: string;
      name: string;
      description: string | null;
      sale_mode: string;
      presentation: string;
      price_cents: number;
      status: string;
      stock: string;
    }[]
  >`select * from products where id = ${productoId}`;
  return fila;
}

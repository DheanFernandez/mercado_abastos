import { randomUUID } from 'node:crypto';
import type { EstadoPuesto } from '@mercado/shared';
import request from 'supertest';
import type { SesionDePrueba } from './fixtures.js';
import type { AppPrueba } from './test-app.js';

// Ayudas de las pruebas de la spec 002. Crean datos por la API (como lo haría el admin), salvo
// `asociarDirecto`, que escribe en la BD para preparar escenarios antes de la fase 4.

export const API = '/api/v1';

const sufijo = () => randomUUID().slice(0, 6).toUpperCase();

export interface SectorCreado {
  id: string;
  name: string;
}

export interface PuestoCreado {
  id: string;
  code: string;
  number: string;
  sectorId: string;
}

export async function crearSector(
  t: AppPrueba,
  admin: SesionDePrueba,
  name = `Sector ${sufijo()}`,
): Promise<SectorCreado> {
  const res = await request(t.http)
    .post(`${API}/sectors`)
    .set(admin.auth)
    .send({ name })
    .expect(201);
  return res.body as SectorCreado;
}

export async function crearPuesto(
  t: AppPrueba,
  admin: SesionDePrueba,
  datos: { sectorId: string; code?: string; number?: string },
): Promise<PuestoCreado> {
  const res = await request(t.http)
    .post(`${API}/stalls`)
    .set(admin.auth)
    .send({
      code: datos.code ?? `P-${sufijo()}`,
      sectorId: datos.sectorId,
      number: datos.number ?? sufijo(),
    })
    .expect(201);
  return res.body as PuestoCreado;
}

/**
 * Asocia un comerciante y fija el estado escribiendo directamente en la BD (sin auditoría). Solo para
 * preparar escenarios; las pruebas de la asociación usan la API (fase 4).
 */
export async function asociarDirecto(
  t: AppPrueba,
  datos: {
    puestoId: string;
    comercianteId: string;
    adminId: string;
    estado?: EstadoPuesto;
    abierta?: boolean;
  },
): Promise<void> {
  await t.sql.begin(async (sql) => {
    await sql`insert into stall_assignments (stall_id, merchant_id, assigned_by)
              values (${datos.puestoId}, ${datos.comercianteId}, ${datos.adminId})`;
    await sql`update stalls set merchant_id = ${datos.comercianteId},
              status = ${datos.estado ?? 'INACTIVO'} where id = ${datos.puestoId}`;
    if (datos.abierta)
      await sql`update stores set is_open = true where stall_id = ${datos.puestoId}`;
  });
}

export interface FilaAuditoria {
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  result: string;
  details: Record<string, unknown>;
}

/** Registros de auditoría de una acción sobre una entidad, en orden de inserción. */
export async function auditoriaDe(
  t: AppPrueba,
  accion: string,
  entidadId: string,
): Promise<FilaAuditoria[]> {
  return t.sql<FilaAuditoria[]>`
    select actor_id, action, entity_type, entity_id, result, details
    from audit_log where action = ${accion} and entity_id = ${entidadId} order by id`;
}

/** Estado actual del puesto y de su tienda, leído directamente de la BD. */
export async function estadoEnBd(
  t: AppPrueba,
  puestoId: string,
): Promise<{ status: string; merchant_id: string | null; is_open: boolean } | undefined> {
  const [fila] = await t.sql<{ status: string; merchant_id: string | null; is_open: boolean }[]>`
    select p.status, p.merchant_id, s.is_open from stalls p join stores s on s.stall_id = p.id
    where p.id = ${puestoId}`;
  return fila;
}

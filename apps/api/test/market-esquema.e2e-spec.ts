import { randomUUID } from 'node:crypto';
import postgres from 'postgres';

// Restricciones de la BD de la spec 002 como red de seguridad (principio IV, data-model.md),
// comprobadas con SQL directo sobre la BD de pruebas a la que el globalSetup aplicó las migraciones.

const sql = postgres(process.env.DATABASE_URL!, { max: 2, onnotice: () => {} });

const TABLAS = ['sectors', 'stalls', 'stall_status_log', 'stall_assignments', 'stores'];
const SEMANA_CERRADA = [
  'LUNES',
  'MARTES',
  'MIERCOLES',
  'JUEVES',
  'VIERNES',
  'SABADO',
  'DOMINGO',
].map((day) => ({ day, closed: true }));

async function insertarComerciante() {
  const [usuario] = await sql<{ id: string }[]>`
    insert into users (email, name, phone, role, status, created_via)
    values (${`c-${randomUUID()}@mail.com`}, 'Rosa Mamani', '987654321', 'COMERCIANTE',
            'PENDIENTE_ACTIVACION', 'ADMIN')
    returning id`;
  return usuario!.id;
}

async function insertarSector(nombre = `Sector ${randomUUID().slice(0, 8)}`) {
  const [sector] = await sql<{ id: string }[]>`
    insert into sectors (name) values (${nombre}) returning id`;
  return sector!.id;
}

async function insertarPuesto(sectorId: string, datos: Record<string, unknown> = {}) {
  const fila = {
    code: `P-${randomUUID().slice(0, 6).toUpperCase()}`,
    sector_id: sectorId,
    number: String(Math.floor(Math.random() * 1e6)),
    ...datos,
  };
  const [puesto] = await sql<{ id: string }[]>`insert into stalls ${sql(fila)} returning id`;
  return puesto!.id;
}

describe('esquema de la spec 002', () => {
  beforeEach(async () => {
    await sql.unsafe(`truncate ${TABLAS.join(', ')}, users cascade`);
  });

  afterAll(async () => {
    await sql.end();
  });

  it('Principio III las cinco tablas de market tienen RLS activado', async () => {
    const filas = await sql<{ relname: string; relrowsecurity: boolean }[]>`
      select relname, relrowsecurity from pg_class
      where relname in ${sql(TABLAS)} and relkind = 'r'`;
    expect(filas).toHaveLength(5);
    expect(filas.every((f) => f.relrowsecurity)).toBe(true);
  });

  it('Principio IV FR-006 la BD rechaza un puesto ACTIVO sin comerciante y lo acepta con él', async () => {
    const sector = await insertarSector();
    await expect(insertarPuesto(sector, { status: 'ACTIVO' })).rejects.toThrow(
      'stalls_activo_con_comerciante',
    );
    const comerciante = await insertarComerciante();
    await expect(
      insertarPuesto(sector, { status: 'ACTIVO', merchant_id: comerciante }),
    ).resolves.toBeTruthy();
  });

  it('Principio IV FR-003 la BD rechaza un código en minúsculas, un código repetido y un número repetido en el sector', async () => {
    const sector = await insertarSector();
    const otro = await insertarSector();
    await expect(insertarPuesto(sector, { code: 'c-01' })).rejects.toThrow('stalls_code_formato');
    await insertarPuesto(sector, { code: 'C-01', number: '12' });
    await expect(insertarPuesto(otro, { code: 'C-01' })).rejects.toThrow('stalls_code_uidx');
    await expect(insertarPuesto(sector, { number: '12' })).rejects.toThrow(
      'stalls_sector_number_uidx',
    );
    await expect(insertarPuesto(otro, { number: '12' })).resolves.toBeTruthy();
  });

  it('Principio IV FR-001 la BD rechaza dos sectores con el mismo nombre sin distinguir mayúsculas', async () => {
    await insertarSector('Carnes');
    await expect(insertarSector('carnes')).rejects.toThrow('sectors_name_uidx');
    await expect(insertarSector(' Verduras')).rejects.toThrow('sectors_name_recortado');
  });

  it('Principio IV FR-002 la BD no deja borrar un sector con puestos', async () => {
    const sector = await insertarSector();
    await insertarPuesto(sector);
    await expect(sql`delete from sectors where id = ${sector}`).rejects.toThrow(
      'stalls_sector_id_sectors_id_fk',
    );
  });

  it('Principio IV FR-011 la BD rechaza dos asociaciones vigentes del mismo puesto', async () => {
    const sector = await insertarSector();
    const puesto = await insertarPuesto(sector);
    const [a, b, admin] = [
      await insertarComerciante(),
      await insertarComerciante(),
      await insertarComerciante(),
    ];
    await sql`insert into stall_assignments (stall_id, merchant_id, assigned_by)
              values (${puesto}, ${a}, ${admin})`;
    await expect(
      sql`insert into stall_assignments (stall_id, merchant_id, assigned_by)
          values (${puesto}, ${b}, ${admin})`,
    ).rejects.toThrow('stall_assignments_vigente_uidx');
    // Cerrada la primera, la segunda sí cabe.
    await sql`update stall_assignments set ended_at = now(), ended_by = ${admin},
              end_reason = 'Traspaso del puesto' where stall_id = ${puesto}`;
    await expect(
      sql`insert into stall_assignments (stall_id, merchant_id, assigned_by)
          values (${puesto}, ${b}, ${admin})`,
    ).resolves.toBeTruthy();
  });

  it('Principio IV FR-020 la BD rechaza un horario que no tenga 7 días', async () => {
    const sector = await insertarSector();
    const puesto = await insertarPuesto(sector);
    const seisDias = SEMANA_CERRADA.slice(1);
    await expect(
      sql`insert into stores (stall_id, name, hours) values (${puesto}, 'Puesto X', ${sql.json(seisDias)})`,
    ).rejects.toThrow('stores_hours_siete_dias');
    await expect(
      sql`insert into stores (stall_id, name, hours) values (${puesto}, 'Puesto X', ${sql.json(SEMANA_CERRADA)})`,
    ).resolves.toBeTruthy();
  });
});

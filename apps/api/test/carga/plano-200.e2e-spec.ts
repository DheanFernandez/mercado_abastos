import { performance } from 'node:perf_hooks';
import request from 'supertest';
import { crearUsuario, sesionDe, type SesionDePrueba } from '../setup/fixtures.js';
import { API, crearPuesto, crearSector } from '../setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from '../setup/test-app.js';

// SC-008 (T071), parte de servidor: el plano de 200 puestos debe dejar margen dentro de los 2 s del
// celular. Presupuesto de servidor: 1 s para GET /stalls, en mediana y en p95.

const SECTORES = 10;
const PUESTOS_POR_SECTOR = 20;
const COMERCIANTES = 50;
const CALENTAMIENTO = 3;
const MEDICIONES = 30;
const PRESUPUESTO_MS = 1000;

const percentil = (ordenados: number[], p: number) =>
  ordenados[Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1)]!;

describe('SC-008 plano digital con 200 puestos', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');

    // Todo por la API del admin, como en producción.
    const puestos: string[] = [];
    for (let s = 1; s <= SECTORES; s++) {
      const sector = await crearSector(t, admin, `Sector ${String(s).padStart(2, '0')}`);
      for (let n = 1; n <= PUESTOS_POR_SECTOR; n++) {
        const numero = String(n).padStart(2, '0');
        const puesto = await crearPuesto(t, admin, {
          sectorId: sector.id,
          code: `S${s}-${numero}`,
          number: numero,
        });
        puestos.push(puesto.id);
      }
    }
    for (let i = 0; i < COMERCIANTES; i++) {
      const comerciante = await crearUsuario(t, { rol: 'COMERCIANTE' });
      const puestoId = puestos[i * 4]!;
      await request(t.http)
        .put(`${API}/stalls/${puestoId}/merchant`)
        .set(admin.auth)
        .send({ merchantId: comerciante.id })
        .expect(200);
      await request(t.http)
        .put(`${API}/stalls/${puestoId}/status`)
        .set(admin.auth)
        .send({ status: 'ACTIVO' })
        .expect(200);
    }
  }, 120_000);

  afterAll(async () => {
    await t.cerrar();
  });

  it('SC-008 GET /stalls del admin responde los 200 puestos en menos de 1 s (mediana y p95 de 30)', async () => {
    const pedir = () => request(t.http).get(`${API}/stalls`).set(admin.auth).expect(200);

    const primera = await pedir();
    const sectores = primera.body as { stalls: { merchant: unknown }[] }[];
    expect(sectores).toHaveLength(SECTORES);
    const todos = sectores.flatMap((s) => s.stalls);
    expect(todos).toHaveLength(SECTORES * PUESTOS_POR_SECTOR);
    expect(todos.filter((p) => p.merchant !== null)).toHaveLength(COMERCIANTES);

    for (let i = 1; i < CALENTAMIENTO; i++) await pedir();
    const tiempos: number[] = [];
    for (let i = 0; i < MEDICIONES; i++) {
      const inicio = performance.now();
      await pedir();
      tiempos.push(performance.now() - inicio);
    }
    tiempos.sort((a, b) => a - b);
    const mediana = percentil(tiempos, 50);
    const p95 = percentil(tiempos, 95);
    console.log(
      `SC-008 GET /stalls (200 puestos, ${primera.text.length} bytes): ` +
        `mediana ${mediana.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, ` +
        `mín ${tiempos[0]!.toFixed(1)} ms, máx ${tiempos.at(-1)!.toFixed(1)} ms`,
    );

    expect(mediana).toBeLessThan(PRESUPUESTO_MS);
    expect(p95).toBeLessThan(PRESUPUESTO_MS);
  });
});

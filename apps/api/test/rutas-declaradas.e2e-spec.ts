import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rutasRegistradas, type Ruta } from './setup/rutas.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Contratos de todas las specs (`specs/NNN-*/contracts/openapi.yaml`), todos con `servers: /api/v1`.
const SPECS = fileURLToPath(new URL('../../../specs/', import.meta.url));
const CONTRATOS = readdirSync(SPECS, { withFileTypes: true })
  .filter((d) => d.isDirectory() && /^\d{3}-/.test(d.name))
  .map((d) => ({ spec: d.name, ruta: join(SPECS, d.name, 'contracts', 'openapi.yaml') }))
  .filter((c) => existsSync(c.ruta));

// Fuera de /api/v1 y del contrato a propósito (plan de la 001, Complexity Tracking VII).
const FUERA_DEL_CONTRATO = new Set(['GET /health', 'GET /health/ready']);

/** Rutas de un contrato como "MÉTODO /ruta" (relativas a /api/v1), leídas sin dependencias de YAML. */
function rutasDeUnContrato(contrato: string): Set<string> {
  const lineas = readFileSync(contrato, 'utf8').split(/\r?\n/);
  const rutas = new Set<string>();
  let enPaths = false;
  let actual = '';
  for (const linea of lineas) {
    if (/^paths:\s*$/.test(linea)) {
      enPaths = true;
      continue;
    }
    if (enPaths && /^\S/.test(linea)) break;
    const ruta = /^ {2}(\/\S*):\s*$/.exec(linea);
    if (ruta) actual = ruta[1]!;
    const metodo = /^ {4}(get|post|put|patch|delete):\s*$/.exec(linea);
    if (metodo && actual) rutas.add(`${metodo[1]!.toUpperCase()} ${actual}`);
  }
  return rutas;
}

/** Unión de las rutas de todos los contratos. */
function rutasDelContrato(): Set<string> {
  return new Set(CONTRATOS.flatMap((c) => [...rutasDeUnContrato(c.ruta)]));
}

describe('rutas declaradas', () => {
  let t: AppPrueba;
  let rutas: Ruta[];

  beforeAll(async () => {
    t = await crearAppPrueba();
    rutas = rutasRegistradas(t);
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('encuentra las rutas de la app', () => {
    expect(rutas.map((r) => r.clave)).toEqual(
      expect.arrayContaining(['GET /health', 'POST /auth/register', 'GET /users']),
    );
  });

  it('FR-030 toda ruta registrada declara @Publico o @Roles', () => {
    const sinDeclarar = rutas.filter((r) => !r.publica && !(r.roles && r.roles.length > 0));
    expect(sinDeclarar.map((r) => r.clave)).toEqual([]);
  });

  it('VII lee los contratos de la 001 (18 rutas), de la 002 (16) y de la 003 (16)', () => {
    const porSpec = Object.fromEntries(
      CONTRATOS.map((c) => [c.spec, rutasDeUnContrato(c.ruta).size]),
    );
    expect(porSpec).toMatchObject({
      '001-auth-usuarios': 18,
      '002-mercado-puestos': 16,
      '003-productos-inventario': 16,
    });
  });

  it('VII toda ruta publicada existe en algún contracts/openapi.yaml', () => {
    const contrato = rutasDelContrato();
    const fuera = rutas
      .map((r) => r.clave)
      .filter((clave) => !FUERA_DEL_CONTRATO.has(clave) && !contrato.has(clave));
    expect(fuera).toEqual([]);
  });

  it('VII toda ruta de los contratos está implementada (falla hasta terminar la fase 5 de la 002)', () => {
    const registradas = new Set(rutas.map((r) => r.clave));
    const pendientes = [...rutasDelContrato()].filter((clave) => !registradas.has(clave));
    expect(pendientes).toEqual([]);
  });
});

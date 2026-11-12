import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rutasRegistradas, type Ruta } from './setup/rutas.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const CONTRATO = fileURLToPath(
  new URL('../../../specs/001-auth-usuarios/contracts/openapi.yaml', import.meta.url),
);

// Fuera de /api/v1 y del contrato a propósito (plan, Complexity Tracking VII).
const FUERA_DEL_CONTRATO = new Set(['GET /health', 'GET /health/ready']);

/** Rutas del contrato como "MÉTODO /ruta" (relativas a /api/v1), leídas sin dependencias de YAML. */
function rutasDelContrato(): Set<string> {
  const lineas = readFileSync(CONTRATO, 'utf8').split(/\r?\n/);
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

  it('VII toda ruta publicada existe en contracts/openapi.yaml', () => {
    const contrato = rutasDelContrato();
    expect(contrato.size).toBe(18);
    const fuera = rutas
      .map((r) => r.clave)
      .filter((clave) => !FUERA_DEL_CONTRATO.has(clave) && !contrato.has(clave));
    expect(fuera).toEqual([]);
  });
});

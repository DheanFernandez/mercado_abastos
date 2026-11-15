import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Comprobaciones estáticas de arquitectura (constitución, principio II; research R11 de la 002).
// Leen los imports del código fuente; no arrancan la app.

const MODULOS = fileURLToPath(new URL('../src/modules/', import.meta.url));

function archivosTs(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entrada) => {
    const ruta = join(dir, entrada.name);
    if (entrada.isDirectory()) return archivosTs(ruta);
    return entrada.name.endsWith('.ts') && !entrada.name.endsWith('.spec.ts') ? [ruta] : [];
  });
}

/** Especificadores de `import … from '…'`, `export … from '…'` e `import('…')`. */
function imports(codigo: string): string[] {
  const patron = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;
  return [...codigo.matchAll(patron)].map((m) => m[1]!);
}

const PAQUETES_PROHIBIDOS = /^(@nestjs\/|drizzle-orm|postgres$|ioredis$|bullmq$)/;
const CAPAS_EXTERIORES = /\/(infrastructure|presentation|application)\//;

describe('arquitectura', () => {
  const carpetasDomain = readdirSync(MODULOS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => join(MODULOS, d.name, 'domain'))
    .filter((dir) => {
      try {
        return readdirSync(dir).length >= 0;
      } catch {
        return false;
      }
    });

  it('Principio II encuentra las carpetas domain de los módulos', () => {
    expect(carpetasDomain.length).toBeGreaterThanOrEqual(2);
  });

  it('Principio II ningún archivo de domain/ importa NestJS, Drizzle, postgres, Redis, BullMQ ni capas exteriores', () => {
    const violaciones = carpetasDomain.flatMap((dir) =>
      archivosTs(dir).flatMap((archivo) =>
        imports(readFileSync(archivo, 'utf8'))
          .filter(
            (especificador) =>
              PAQUETES_PROHIBIDOS.test(especificador) ||
              (especificador.startsWith('.') && CAPAS_EXTERIORES.test(`/${especificador}/`)) ||
              /(^|\/)\.\.\/(infrastructure|presentation|application)(\/|$)/.test(especificador),
          )
          .map((especificador) => `${relative(MODULOS, archivo)} → ${especificador}`),
      ),
    );
    expect(violaciones).toEqual([]);
  });

  const MARKET = join(MODULOS, 'market');
  const relativo = (archivo: string) => relative(MODULOS, archivo).split(sep).join('/');

  it('RB-01 los casos de uso del comerciante (mis-puestos/) no usan el repositorio de puestos ni leen puestos por id: solo AccesoPuestos', () => {
    const archivos = archivosTs(join(MARKET, 'application', 'mis-puestos'));
    expect(archivos.length).toBeGreaterThan(0);
    const violaciones = archivos.flatMap((archivo) => {
      const codigo = readFileSync(archivo, 'utf8');
      return [/PUESTOS_REPOSITORY|PuestosRepository/, /\.porId\(/, /\.buscarPorId\(/]
        .filter((patron) => patron.test(codigo))
        .map((patron) => `${relativo(archivo)} usa ${patron.source}`);
    });
    expect(violaciones).toEqual([]);
  });

  it('RB-01 solo AccesoPuestos llama a buscarPropio y listarDeComerciante (además del repositorio que los implementa)', () => {
    const PERMITIDOS = new Set([
      'market/application/acceso-puestos.service.ts',
      'market/application/ports/puestos.repository.ts',
      'market/infrastructure/drizzle-puestos.repository.ts',
    ]);
    const usos = archivosTs(MODULOS)
      .filter((archivo) =>
        /\b(buscarPropio|listarDeComerciante)\b/.test(readFileSync(archivo, 'utf8')),
      )
      .map(relativo)
      .filter((archivo) => !PERMITIDOS.has(archivo));
    expect(usos).toEqual([]);
  });

  // ---------- Spec 003 (catalog) ----------

  const CATALOG = join(MODULOS, 'catalog');
  const COMUN_STORAGE = fileURLToPath(new URL('../src/common/storage/', import.meta.url));

  it('Principio II catalog solo toca market a través de AccesoPuestos: ningún import de infrastructure, puertos ni repositorios de market', () => {
    const violaciones = archivosTs(CATALOG).flatMap((archivo) =>
      imports(readFileSync(archivo, 'utf8'))
        .filter(
          (especificador) =>
            /\/market\//.test(especificador) || especificador.startsWith('../market/'),
        )
        .filter(
          (especificador) =>
            !/market\/(application\/acceso-puestos\.service|market\.module|domain\/tipos)\.js$/.test(
              especificador,
            ) &&
            // Excepción documentada (plan, Complexity Tracking): la FK hacia `stalls` del esquema.
            !(
              relativo(archivo) === 'catalog/infrastructure/schema.ts' &&
              especificador.endsWith('market/infrastructure/schema.js')
            ),
        )
        .map((especificador) => `${relativo(archivo)} → ${especificador}`),
    );
    expect(violaciones).toEqual([]);
  });

  it('RB-01 los casos de uso de catalog obtienen puestos solo con AccesoPuestos (nunca PuestosRepository)', () => {
    const violaciones = archivosTs(join(CATALOG, 'application')).flatMap((archivo) => {
      const codigo = readFileSync(archivo, 'utf8');
      return [/PUESTOS_REPOSITORY|PuestosRepository/, /\.porId\(/, /\.buscarPropio\(/]
        .filter((patron) => patron.test(codigo))
        .map((patron) => `${relativo(archivo)} usa ${patron.source}`);
    });
    expect(violaciones).toEqual([]);
  });

  it('Principio II market no importa nada de catalog', () => {
    const violaciones = archivosTs(MARKET)
      .filter((archivo) =>
        imports(readFileSync(archivo, 'utf8')).some((e) => /\/catalog\//.test(e)),
      )
      .map(relativo);
    expect(violaciones).toEqual([]);
  });

  it('Principio II ruta-imagen.ts (reglas puras de Storage) no importa NestJS, Drizzle ni el SDK de Storage', () => {
    const codigo = readFileSync(join(COMUN_STORAGE, 'ruta-imagen.ts'), 'utf8');
    const prohibidos = imports(codigo).filter(
      (e) => PAQUETES_PROHIBIDOS.test(e) || e.startsWith('@supabase/') || e.startsWith('../../'),
    );
    expect(prohibidos).toEqual([]);
  });

  it('Principio III solo el adaptador de Supabase importa el SDK de Storage', () => {
    const usos = archivosTs(fileURLToPath(new URL('../src/', import.meta.url)))
      .filter((archivo) =>
        imports(readFileSync(archivo, 'utf8')).some((e) => e.startsWith('@supabase/')),
      )
      .map((archivo) => archivo.split(sep).join('/'))
      .filter((archivo) => !archivo.endsWith('common/storage/almacen-supabase.ts'));
    expect(usos).toEqual([]);
  });
});

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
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
});

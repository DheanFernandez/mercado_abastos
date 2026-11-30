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

  // ---- Specs 005+006: orders, inventory y el marketplace público (plan, Complexity Tracking) ----
  const ORDERS = join(MODULOS, 'orders');
  const INVENTORY = join(MODULOS, 'inventory');

  /** Tablas de market y auth que ningún SQL de TypeScript de orders, inventory o catalog toca. */
  const TABLAS_AJENAS =
    /\b(?:from|join|into|update)\s+(?:public\.)?(?:stalls|stores|sectors|users)\b/i;

  it('Principio II orders e inventory solo importan de otros módulos lo permitido (AccesoPuestos, auth, audit y los esquemas para FK)', () => {
    const PERMITIDO =
      /(market\/application\/acceso-puestos\.service|market\/market\.module|market\/domain\/tipos|auth\/|audit\/|catalog\/infrastructure\/schema|market\/infrastructure\/schema|orders\/infrastructure\/schema|inventory\/inventory\.module|inventory\/application\/|payments\/payments\.module|payments\/application\/ejecutar-reembolsos\.use-case|payments\/application\/totales-pagos\.use-case)/;
    const violaciones = [...archivosTs(ORDERS), ...archivosTs(INVENTORY)].flatMap((archivo) =>
      imports(readFileSync(archivo, 'utf8'))
        .filter((e) =>
          /\.\.\/(\.\.\/)*(market|catalog|auth|audit|orders|inventory|payments)\//.test(e),
        )
        .filter((e) => !PERMITIDO.test(e))
        .map((e) => `${relativo(archivo)} → ${e}`),
    );
    expect(violaciones).toEqual([]);
  });

  it('Principio II ningún SQL de orders, inventory ni catalog lee o escribe las tablas de market o auth (la visibilidad pública sale de la vista v_puestos_publicos)', () => {
    const violaciones = [...archivosTs(ORDERS), ...archivosTs(INVENTORY), ...archivosTs(CATALOG)]
      .filter((archivo) => !archivo.endsWith('schema.ts'))
      .filter((archivo) => TABLAS_AJENAS.test(readFileSync(archivo, 'utf8')))
      .map(relativo);
    expect(violaciones).toEqual([]);
  });

  it('Principio II market no importa nada de orders ni de inventory y catalog no importa de orders', () => {
    const importaDe = (archivo: string, modulos: RegExp) =>
      imports(readFileSync(archivo, 'utf8')).some((e) => modulos.test(e));
    const violaciones = [
      ...archivosTs(MARKET).filter((a) => importaDe(a, /\/(orders|inventory)\//)),
      ...archivosTs(CATALOG).filter((a) => importaDe(a, /\/(orders|inventory)\//)),
    ].map(relativo);
    expect(violaciones).toEqual([]);
  });

  it('RB-03 orders e inventory no actualizan products desde TypeScript: el stock cambia solo por las funciones SQL', () => {
    const violaciones = [...archivosTs(ORDERS), ...archivosTs(INVENTORY)]
      .filter((archivo) => !archivo.endsWith('schema.ts'))
      .filter((archivo) =>
        /\bupdate\s+(?:public\.)?products\b|\.update\(\s*products\s*\)/i.test(
          readFileSync(archivo, 'utf8'),
        ),
      )
      .map(relativo);
    expect(violaciones).toEqual([]);
  });

  it('Principio II los casos de uso de orders obtienen los puestos del comerciante solo con AccesoPuestos', () => {
    const violaciones = archivosTs(join(ORDERS, 'application')).flatMap((archivo) => {
      const codigo = readFileSync(archivo, 'utf8');
      return [/PUESTOS_REPOSITORY|PuestosRepository/, /\.buscarPropio\(/]
        .filter((patron) => patron.test(codigo))
        .map((patron) => `${relativo(archivo)} usa ${patron.source}`);
    });
    expect(violaciones).toEqual([]);
  });

  // ---- Spec 008: payments (plan, Constitution Check II y X) ----
  const PAYMENTS = join(MODULOS, 'payments');

  it('Principio II payments solo importa de otros módulos auth, audit y los esquemas (FK) de orders: nunca sus casos de uso ni repositorios', () => {
    const PERMITIDO = /(auth\/|audit\/|orders\/infrastructure\/schema)/;
    const violaciones = archivosTs(PAYMENTS).flatMap((archivo) =>
      imports(readFileSync(archivo, 'utf8'))
        .filter((e) => /\.\.\/(\.\.\/)*(market|catalog|auth|audit|orders|inventory)\//.test(e))
        .filter((e) => !PERMITIDO.test(e))
        .map((e) => `${relativo(archivo)} → ${e}`),
    );
    expect(violaciones).toEqual([]);
  });

  it('Principio II ningún SQL de payments lee o escribe tablas de otros módulos: lo cruzado son las funciones SQL de pago', () => {
    const AJENAS =
      /(?:from|join|into|update)\s+(?:public\.)?(?:orders|sub_orders|order_items|products|stock_movements|stalls|stores|sectors|users)/i;
    const violaciones = archivosTs(PAYMENTS)
      .filter((archivo) => !archivo.endsWith('schema.ts'))
      .filter((archivo) => AJENAS.test(readFileSync(archivo, 'utf8')))
      .map(relativo);
    expect(violaciones).toEqual([]);
  });

  it('Principio X el SDK de Mercado Pago solo lo importa su adaptador (y nada del dominio ni de application)', () => {
    const usan = archivosTs(MODULOS)
      .filter((archivo) => imports(readFileSync(archivo, 'utf8')).some((e) => e === 'mercadopago'))
      .map(relativo);
    expect(usan).toEqual(['payments/infrastructure/mercadopago-pasarela.ts']);
  });

  it('FR-005 el dominio de payments no importa nada de NestJS, BD, Redis ni del SDK', () => {
    const violaciones = archivosTs(join(PAYMENTS, 'domain')).flatMap((archivo) =>
      imports(readFileSync(archivo, 'utf8'))
        .filter((e) => PAQUETES_PROHIBIDOS.test(e) || e === 'mercadopago')
        .map((e) => `${relativo(archivo)} → ${e}`),
    );
    expect(violaciones).toEqual([]);
  });

  it('Principio II ni market, catalog ni inventory importan de payments, y payments no usa el repositorio de orders', () => {
    const violaciones = [...archivosTs(MARKET), ...archivosTs(CATALOG), ...archivosTs(INVENTORY)]
      .filter((a) => imports(readFileSync(a, 'utf8')).some((e) => /\/payments\//.test(e)))
      .map(relativo);
    expect(violaciones).toEqual([]);
  });
});

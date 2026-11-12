import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Sql } from 'postgres';

export interface Migracion {
  /** Prefijo numérico del archivo (`20261011210313`), como lo registra Supabase CLI. */
  version: string;
  nombre: string;
  sql: string;
}

/** Lee los `*.sql` de `supabase/migrations`, en el mismo orden en que los aplica Supabase CLI. */
export async function leerMigraciones(directorio: string): Promise<Migracion[]> {
  const archivos = (await readdir(directorio)).filter((a) => a.endsWith('.sql')).sort();
  return Promise.all(
    archivos.map(async (archivo) => {
      const [version = archivo, ...resto] = archivo.replace(/\.sql$/, '').split('_');
      return {
        version,
        nombre: resto.join('_'),
        sql: await readFile(join(directorio, archivo), 'utf8'),
      };
    }),
  );
}

/**
 * Aplica a `db` las migraciones de `directorio` que aún no estén registradas, cada una en su
 * transacción, y las registra en `supabase_migrations.schema_migrations` (la misma tabla que usa
 * Supabase CLI). Es idempotente: una segunda ejecución no aplica nada. Devuelve los archivos
 * aplicados. Solo para BD locales (pruebas e2e y Docker de desarrollo); en Supabase se usa
 * `supabase db push`.
 */
export async function aplicarMigraciones(db: Sql, directorio: string): Promise<string[]> {
  await db.unsafe(`
    create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (
      version text primary key,
      statements text[],
      name text
    );`);
  const filas = await db<{ version: string }[]>`
    select version from supabase_migrations.schema_migrations`;
  const hechas = new Set(filas.map((fila) => fila.version));
  const aplicadas: string[] = [];
  for (const migracion of await leerMigraciones(directorio)) {
    if (hechas.has(migracion.version)) continue;
    const archivo = `${migracion.version}_${migracion.nombre}.sql`;
    try {
      await db.begin(async (tx) => {
        await tx.unsafe(migracion.sql);
        await tx.unsafe(
          'insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)',
          [migracion.version, migracion.nombre],
        );
      });
    } catch (error) {
      throw new Error(`Falló la migración ${archivo}: ${(error as Error).message}`);
    }
    aplicadas.push(archivo);
  }
  return aplicadas;
}

const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** true si la URL de PostgreSQL apunta a este equipo (Docker local), nunca a Supabase. */
export function esBdLocal(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return HOSTS_LOCALES.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

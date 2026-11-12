import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { esBdLocal, leerMigraciones } from './migraciones.js';

describe('migraciones locales', () => {
  it('leerMigraciones devuelve solo los .sql, ordenados, con versión y nombre', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'migraciones-'));
    try {
      await writeFile(join(dir, '20261102000000_segunda_parte.sql'), 'select 2;');
      await writeFile(join(dir, '20261011210313_auth_usuarios.sql'), 'select 1;');
      await writeFile(join(dir, 'notas.md'), 'no es una migración');
      expect(await leerMigraciones(dir)).toEqual([
        { version: '20261011210313', nombre: 'auth_usuarios', sql: 'select 1;' },
        { version: '20261102000000', nombre: 'segunda_parte', sql: 'select 2;' },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ['postgresql://postgres:postgres@127.0.0.1:54320/mercado_dev', true],
    ['postgresql://postgres:postgres@localhost:54329/mercado_test', true],
    ['postgresql://postgres:x@[::1]:5432/db', true],
    ['postgresql://postgres.ref:x@aws-0-sa-east-1.pooler.supabase.com:5432/postgres', false],
    ['postgresql://postgres:x@db.ref.supabase.co:5432/postgres', false],
    ['postgresql://postgres:x@127.0.0.1.nip.io:5432/db', false],
    ['no es una url', false],
    [undefined, false],
  ])('esBdLocal(%s) = %s', (url, esperado) => {
    expect(esBdLocal(url)).toBe(esperado);
  });
});

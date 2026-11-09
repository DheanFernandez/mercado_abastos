import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dirname } from 'node:path';
import { BuzonLocalCorreos, CARPETA_BUZON } from './buzon-local-correos.js';

const correo = {
  para: 'ana@mail.com',
  asunto: 'Activa tu cuenta',
  tipo: 'activacion',
  html: '<a href="http://localhost:3000/activar#t=abc">Activar</a>',
  texto: 'Entra a http://localhost:3000/activar#t=abc',
};
const DESARROLLO = { EMAIL_PROVIDER: 'console', NODE_ENV: 'development' } as const;
const INSTANTE = () => new Date('2026-11-08T19:45:12.123Z');

describe('BuzonLocalCorreos', () => {
  let carpeta: string;

  beforeEach(async () => {
    carpeta = await mkdtemp(join(tmpdir(), 'buzon-'));
  });

  afterEach(async () => {
    await rm(carpeta, { recursive: true, force: true });
  });

  it('FR-042 con console y development guarda el correo completo en <fecha>-<tipo>.txt', async () => {
    const buzon = new BuzonLocalCorreos(DESARROLLO, carpeta, INSTANTE);

    await buzon.guardar(correo);

    const archivo = '2026-11-08T19-45-12-123Z-activacion.txt';
    expect(await readdir(carpeta)).toEqual([archivo]);
    const contenido = await readFile(join(carpeta, archivo), 'utf8');
    // Completo: destinatario, asunto y los dos cuerpos con el enlace y su token sin redactar.
    expect(contenido).toContain('Para: ana@mail.com');
    expect(contenido).toContain('Asunto: Activa tu cuenta');
    expect(contenido).toContain('Entra a http://localhost:3000/activar#t=abc');
    expect(contenido).toContain('<a href="http://localhost:3000/activar#t=abc">Activar</a>');
  });

  it('FR-042 dos correos en el mismo instante no se pisan', async () => {
    const buzon = new BuzonLocalCorreos(DESARROLLO, carpeta, INSTANTE);

    await buzon.guardar(correo);
    await buzon.guardar({ ...correo, para: 'otra@mail.com' });

    expect(await readdir(carpeta)).toHaveLength(2);
  });

  it('FR-042 no escribe nada si falta NODE_ENV ni con NODE_ENV test, production, otro valor u otro proveedor', async () => {
    const entornos = [
      { EMAIL_PROVIDER: 'console', NODE_ENV: undefined },
      { EMAIL_PROVIDER: 'console', NODE_ENV: '' },
      { EMAIL_PROVIDER: 'console', NODE_ENV: 'Development' },
      { EMAIL_PROVIDER: 'console', NODE_ENV: 'test' },
      { EMAIL_PROVIDER: 'console', NODE_ENV: 'production' },
      { EMAIL_PROVIDER: 'brevo', NODE_ENV: 'development' },
      { EMAIL_PROVIDER: 'brevo', NODE_ENV: 'production' },
    ];

    for (const entorno of entornos) {
      const buzon = new BuzonLocalCorreos(entorno, carpeta);
      expect(buzon.habilitado, JSON.stringify(entorno)).toBe(false);
      await buzon.guardar(correo);
    }

    expect(await readdir(carpeta)).toEqual([]);
  });

  it('FR-042 fuera de development ni siquiera crea la carpeta', async () => {
    const inexistente = join(carpeta, 'no-debe-existir');

    await new BuzonLocalCorreos(
      { EMAIL_PROVIDER: 'console', NODE_ENV: 'production' },
      inexistente,
    ).guardar(correo);

    await expect(readdir(inexistente)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('FR-042 el tipo no puede salirse de la carpeta', async () => {
    const buzon = new BuzonLocalCorreos(DESARROLLO, carpeta, INSTANTE);

    await buzon.guardar({ ...correo, tipo: '../../etc/passwd' });
    await buzon.guardar({ ...correo, tipo: undefined });

    expect((await readdir(carpeta)).sort()).toEqual([
      '2026-11-08T19-45-12-123Z-correo.txt',
      '2026-11-08T19-45-12-123Z-etc-passwd.txt',
    ]);
  });

  it('FR-042 la carpeta es apps/api/.correos aunque el proceso arranque en otro directorio', async () => {
    // Se resuelve respecto al archivo, no a process.cwd(): su padre es la raíz del paquete `api`.
    const raiz = dirname(CARPETA_BUZON);
    const paquete = JSON.parse(await readFile(join(raiz, 'package.json'), 'utf8')) as {
      name: string;
    };

    expect(paquete.name).toBe('api');
    expect(CARPETA_BUZON).toBe(join(raiz, '.correos'));
  });

  it('FR-042 un fallo al escribir no lanza: no bloquea el envío', async () => {
    // La "carpeta" es un archivo existente, así que crear archivos dentro falla.
    const buzon = new BuzonLocalCorreos(DESARROLLO, import.meta.filename);

    await expect(buzon.guardar(correo)).resolves.toBeUndefined();
  });
});

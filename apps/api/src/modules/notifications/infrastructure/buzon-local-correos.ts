import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger } from '@nestjs/common';
import type { Correo } from '../application/email-sender.port.js';

/**
 * Carpeta del buzón: siempre `apps/api/.correos`, resuelta respecto a este archivo y no al directorio de
 * trabajo (desde `src/modules/notifications/infrastructure` o desde `dist/...`, cuatro niveles sobre la
 * raíz de `apps/api`).
 */
export const CARPETA_BUZON = fileURLToPath(new URL('../../../../.correos', import.meta.url));

const MAX_REPETIDOS = 1000;

/**
 * Buzón de archivos para desarrollo local (FR-042, research R7): guarda cada correo completo, con su
 * enlace sin redactar, en `<carpeta>/<fecha>-<tipo>.txt`. El log de la API redacta los secretos, así que
 * sin esto el enlace de activación o recuperación no se podría leer en local.
 *
 * **Solo** escribe con `EMAIL_PROVIDER=console` y `NODE_ENV` literalmente `development` en el entorno
 * real del proceso (`process.env`), no el valor por defecto de la configuración: si falta `NODE_ENV`, o
 * es cualquier otro, `guardar` no hace nada (ni crea la carpeta). Un fallo al escribir solo se registra.
 */
export class BuzonLocalCorreos {
  private readonly logger = new Logger(BuzonLocalCorreos.name);

  constructor(
    private readonly entorno: { EMAIL_PROVIDER: string; NODE_ENV: string | undefined },
    private readonly carpeta: string = CARPETA_BUZON,
    private readonly ahora: () => Date = () => new Date(),
  ) {}

  get habilitado(): boolean {
    return this.entorno.EMAIL_PROVIDER === 'console' && this.entorno.NODE_ENV === 'development';
  }

  async guardar(correo: Correo): Promise<void> {
    if (!this.habilitado) return;
    try {
      const fecha = this.ahora();
      await mkdir(this.carpeta, { recursive: true });
      await this.escribir(nombreBase(correo, fecha), contenido(correo, fecha));
    } catch (error) {
      // Sin el contenido: lleva el enlace con el token.
      const motivo = error instanceof Error ? error.message || error.name : String(error);
      this.logger.warn(`No se pudo guardar el correo en el buzón local: ${motivo}`);
    }
  }

  /** `wx` no pisa un archivo existente: dos correos del mismo instante llevan un sufijo. */
  private async escribir(base: string, texto: string): Promise<void> {
    for (let n = 1; n <= MAX_REPETIDOS; n++) {
      const archivo = join(this.carpeta, `${n === 1 ? base : `${base}-${n}`}.txt`);
      try {
        await writeFile(archivo, texto, { encoding: 'utf8', flag: 'wx' });
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    throw new Error('demasiados correos con el mismo nombre');
  }
}

function nombreBase(correo: Correo, fecha: Date): string {
  // Sin ":" ni "." (Windows). El tipo solo lleva letras, números y guiones: no puede salirse de la carpeta.
  const marca = fecha.toISOString().replace(/[:.]/g, '-');
  const tipo =
    (correo.tipo ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'correo';
  return `${marca}-${tipo}`;
}

function contenido(correo: Correo, fecha: Date): string {
  return [
    `Fecha: ${fecha.toISOString()}`,
    `Para: ${correo.para}`,
    `Asunto: ${correo.asunto}`,
    `Tipo: ${correo.tipo ?? 'correo'}`,
    '',
    '=== TEXTO ===',
    correo.texto,
    '',
    '=== HTML ===',
    correo.html,
    '',
  ].join('\n');
}

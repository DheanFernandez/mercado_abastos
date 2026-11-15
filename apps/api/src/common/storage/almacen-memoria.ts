import { randomUUID } from 'node:crypto';
import { ErrorDominio } from '../domain/error-dominio.js';
import type { AlmacenImagenes, InfoObjeto, PermisoSubidaAlmacen } from './almacen-imagenes.port.js';

export type OperacionAlmacen = 'firmar' | 'info' | 'borrar';

export interface OpcionesAlmacenMemoria {
  /**
   * Si es true, `firmarSubida` da el objeto por subido con el tipo y tamaño declarados (desarrollo
   * local y Playwright, donde el navegador no sube nada real). Las pruebas de integración lo dejan
   * en false y usan `simularSubida`.
   */
  autoSubida?: boolean;
  urlBase?: string;
}

/** Doble en memoria del almacenamiento (research R4): desarrollo local y pruebas. Sin estado compartido. */
export class AlmacenImagenesMemoria implements AlmacenImagenes {
  readonly firmadas = new Map<string, string>();
  readonly objetos = new Map<string, InfoObjeto>();
  readonly borrados: string[] = [];
  private readonly fallos = new Set<OperacionAlmacen>();
  private readonly autoSubida: boolean;
  private readonly urlBase: string;

  constructor(opciones: OpcionesAlmacenMemoria = {}) {
    this.autoSubida = opciones.autoSubida ?? false;
    this.urlBase = (opciones.urlBase ?? 'http://almacen.memoria.local').replace(/\/$/, '');
  }

  /** Marca el objeto como subido por el navegador (lo que haría el `PUT` a la URL firmada). */
  simularSubida(ruta: string, tipo: string, tamanoBytes: number): void {
    this.objetos.set(ruta, { tipo, tamanoBytes });
  }

  /** La operación siguiente (y las que le sigan, hasta `restablecer`) lanza SERVICIO_NO_DISPONIBLE. */
  provocarFallo(operacion: OperacionAlmacen): void {
    this.fallos.add(operacion);
  }

  restablecer(): void {
    this.fallos.clear();
    this.firmadas.clear();
    this.objetos.clear();
    this.borrados.length = 0;
  }

  private comprobar(operacion: OperacionAlmacen): void {
    if (this.fallos.has(operacion)) {
      throw new ErrorDominio(
        'SERVICIO_NO_DISPONIBLE',
        'El almacenamiento de imágenes no está disponible. Inténtalo de nuevo.',
      );
    }
  }

  async firmarSubida(
    ruta: string,
    declarado: { tipo: string; tamanoBytes: number },
  ): Promise<PermisoSubidaAlmacen> {
    this.comprobar('firmar');
    const token = randomUUID();
    this.firmadas.set(ruta, token);
    if (this.autoSubida) this.simularSubida(ruta, declarado.tipo, declarado.tamanoBytes);
    return {
      uploadUrl: `${this.urlBase}/object/upload/sign/${ruta}?token=${token}`,
      token,
      path: ruta,
      expiraEn: new Date(Date.now() + 2 * 3600 * 1000),
    };
  }

  async info(ruta: string): Promise<InfoObjeto | null> {
    this.comprobar('info');
    return this.objetos.get(ruta) ?? null;
  }

  async borrar(ruta: string): Promise<void> {
    this.comprobar('borrar');
    this.objetos.delete(ruta);
    this.borrados.push(ruta);
  }

  urlPublica(ruta: string): string {
    return `${this.urlBase}/object/public/${ruta}`;
  }
}

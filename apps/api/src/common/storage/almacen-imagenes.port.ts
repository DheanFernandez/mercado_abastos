/** Token de inyección del puerto de almacenamiento de imágenes (spec 003, research R4). */
export const ALMACEN_IMAGENES = Symbol('ALMACEN_IMAGENES');

export interface PermisoSubidaAlmacen {
  /** URL firmada de un solo objeto. Nunca se audita ni se registra (FR-027). */
  uploadUrl: string;
  token: string;
  path: string;
  expiraEn: Date;
}

export interface InfoObjeto {
  tamanoBytes: number;
  /** Tipo MIME real del objeto almacenado. */
  tipo: string;
}

/**
 * Almacenamiento de las imágenes públicas del catálogo y de las tiendas. Los fallos del servicio
 * externo se lanzan como `ErrorDominio('SERVICIO_NO_DISPONIBLE')` (principio X): el resto del
 * catálogo sigue funcionando sin imágenes.
 */
export interface AlmacenImagenes {
  /** Firma la subida de `ruta` (solo crear: un segundo `PUT` a la misma ruta falla). */
  firmarSubida(
    ruta: string,
    declarado: { tipo: string; tamanoBytes: number },
  ): Promise<PermisoSubidaAlmacen>;
  /** Datos reales del objeto o `null` si no existe. */
  info(ruta: string): Promise<InfoObjeto | null>;
  /** Borra el objeto; borrar uno inexistente no es un error. */
  borrar(ruta: string): Promise<void>;
  /** URL pública de lectura (el bucket es público). */
  urlPublica(ruta: string): string;
}

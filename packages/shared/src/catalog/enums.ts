// Enums y límites de la spec 003 (data-model.md). Mismo estilo que market/enums.ts.

export const ModoVenta = {
  POR_UNIDAD: 'POR_UNIDAD',
  POR_KILO: 'POR_KILO',
} as const;
export type ModoVenta = (typeof ModoVenta)[keyof typeof ModoVenta];
export const MODOS_VENTA = Object.values(ModoVenta) as [ModoVenta, ...ModoVenta[]];

export const EstadoProducto = {
  ACTIVO: 'ACTIVO',
  INACTIVO: 'INACTIVO',
} as const;
export type EstadoProducto = (typeof EstadoProducto)[keyof typeof EstadoProducto];
export const ESTADOS_PRODUCTO = Object.values(EstadoProducto) as [
  EstadoProducto,
  ...EstadoProducto[],
];

/** Valores de `details.regla` en un `OPERACION_NO_PERMITIDA` de la 003 (`PUESTO_NO_ACTIVO` es de ReglaMercado). */
export const ReglaCatalogo = {
  CATEGORIA_INACTIVA: 'CATEGORIA_INACTIVA',
  LIMITE_IMAGENES: 'LIMITE_IMAGENES',
  MODO_VENTA_INMUTABLE: 'MODO_VENTA_INMUTABLE',
} as const;
export type ReglaCatalogo = (typeof ReglaCatalogo)[keyof typeof ReglaCatalogo];
export const REGLAS_CATALOGO = Object.values(ReglaCatalogo) as [ReglaCatalogo, ...ReglaCatalogo[]];

/** Límites de FR-005, FR-011, FR-015 y FR-017. */
export const PRECIO_MAXIMO_CENTIMOS = 9_999_999;
export const STOCK_MAXIMO_MILESIMAS = 9_999_999_999;
export const MAX_IMAGENES_PRODUCTO = 3;
export const MAX_BYTES_IMAGEN = 2_097_152;
export const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type TipoImagen = (typeof TIPOS_IMAGEN)[number];
/** Extensión con la que se guarda cada tipo (la decide la API, no el cliente). */
export const EXTENSION_POR_TIPO: Record<TipoImagen, 'jpg' | 'png' | 'webp'> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
export const BUCKET_IMAGENES = 'mercado-imagenes';

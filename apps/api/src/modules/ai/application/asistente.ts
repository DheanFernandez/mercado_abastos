/** Un producto del catálogo que se puede comprar ahora (activo, con stock, de un puesto activo). */
export interface ProductoDisponible {
  id: string;
  nombre: string;
  presentacion: string;
  modoVenta: 'POR_UNIDAD' | 'POR_KILO';
  precioCentimos: number;
  stockMilesimas: number;
  puestoId: string;
  puestoCodigo: string;
  puestoNombre: string;
}

export interface SugerenciaAsistente {
  productId: string;
  nombre: string;
  presentacion: string;
  modoVenta: 'POR_UNIDAD' | 'POR_KILO';
  precioCentimos: number;
  puestoId: string;
  puestoCodigo: string;
  puestoNombre: string;
  /** Cantidad sugerida en milésimas (1 unidad = 1000; 0,5 kg = 500), ya acotada al stock. */
  cantidadMilesimas: number;
}

export interface RespuestaAsistente {
  explicacion: string;
  sugerencias: SugerenciaAsistente[];
}

/** Puerto de lectura del catálogo para el asistente. */
export interface CatalogoDisponible {
  listar(limite: number): Promise<ProductoDisponible[]>;
}
export const CATALOGO_DISPONIBLE = Symbol('CATALOGO_DISPONIBLE');

/** Puerto del modelo de IA: devuelve el texto (JSON) que generó. */
export interface ClienteIa {
  generarJson(instrucciones: string, peticion: string): Promise<string>;
}
/** `null` cuando no hay GEMINI_API_KEY. */
export const CLIENTE_IA = Symbol('CLIENTE_IA');

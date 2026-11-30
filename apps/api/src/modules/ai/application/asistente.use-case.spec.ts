import { describe, expect, it } from 'vitest';
import type { ProductoDisponible } from './asistente.js';
import { AsistenteComprasUseCase } from './asistente.use-case.js';

const producto = (
  id: string,
  modo: 'POR_UNIDAD' | 'POR_KILO',
  stockMilesimas: number,
): ProductoDisponible => ({
  id,
  nombre: `Producto ${id}`,
  presentacion: modo === 'POR_KILO' ? 'kilo' : 'unidad',
  modoVenta: modo,
  precioCentimos: 350,
  stockMilesimas,
  puestoId: 'puesto-1',
  puestoCodigo: 'FRU-01',
  puestoNombre: 'Frutas Ana',
});

describe('AsistenteComprasUseCase (IA simulada)', () => {
  const catalogo = {
    listar: async () => [
      producto('limon', 'POR_KILO', 5000),
      producto('cebolla', 'POR_UNIDAD', 3000),
    ],
  };

  it('descarta ids inventados y repetidos, y ajusta las cantidades al stock', async () => {
    const respuesta = JSON.stringify({
      explicacion: 'Para ceviche necesitas limón y cebolla.',
      productos: [
        { product_id: 'limon', cantidad: 1.3 },
        { product_id: 'inventado', cantidad: 2 },
        { product_id: 'cebolla', cantidad: 10 },
        { product_id: 'limon', cantidad: 1 },
      ],
    });
    const ia = { generarJson: async () => '```json\n' + respuesta + '\n```' };
    const caso = new AsistenteComprasUseCase(catalogo, ia);

    const resultado = await caso.ejecutar('quiero preparar ceviche para 4 personas');

    expect(resultado.explicacion).toBe('Para ceviche necesitas limón y cebolla.');
    expect(resultado.sugerencias.map((s) => [s.productId, s.cantidadMilesimas])).toEqual([
      ['limon', 1250],
      ['cebolla', 3000],
    ]);
  });

  it('responde 503 si no hay cliente de IA', async () => {
    const caso = new AsistenteComprasUseCase(catalogo, null);
    await expect(caso.ejecutar('arroz con pollo')).rejects.toMatchObject({ statusCode: 503 });
  });
});

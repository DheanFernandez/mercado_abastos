import { PAGO_TIMEOUT_MS } from '@mercado/shared';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { admiteAutoReturn, MercadoPagoPasarela } from './mercadopago-pasarela.js';

const TOKEN = 'TEST-1234567890123456-token-secreto-de-prueba';
const BASE = 'https://api.mercadopago.com';
const PEDIDO = '0b5d8f0e-1d1c-4c63-9c55-1f5a7b9f1a11';

const servidor = setupServer();
beforeAll(() => servidor.listen({ onUnhandledRequest: 'error' }));
afterEach(() => servidor.resetHandlers());
afterAll(() => servidor.close());

const pasarela = new MercadoPagoPasarela(TOKEN);

describe('MercadoPagoPasarela (adaptador real con msw)', () => {
  it('FR-003 la preferencia lleva un ítem por subpedido y el envío, referencia, avisos y vencimiento', async () => {
    let cuerpo: Record<string, unknown> = {};
    let autorizacion: string | null = null;
    servidor.use(
      http.post(`${BASE}/checkout/preferences`, async ({ request }) => {
        cuerpo = (await request.json()) as Record<string, unknown>;
        autorizacion = request.headers.get('authorization');
        return HttpResponse.json({
          id: 'pref-1',
          init_point: 'https://www.mercadopago.com.pe/checkout/v1/redirect?pref_id=pref-1',
          sandbox_init_point:
            'https://sandbox.mercadopago.com.pe/checkout/v1/redirect?pref_id=pref-1',
        });
      }),
    );
    const expiraEn = new Date('2026-11-29T15:30:00.000Z');
    const creada = await pasarela.crearPreferencia({
      pedidoId: PEDIDO,
      items: [
        { id: 'sub-1', titulo: 'Puesto FRU-01 – 2 productos', precioCents: 1250 },
        { id: 'sub-2', titulo: 'Puesto ABA-01 – 1 producto', precioCents: 2310 },
        { id: 'envio', titulo: 'Envío', precioCents: 500 },
      ],
      expiraEn,
      notificationUrl: 'https://api.ejemplo.pe/api/v1/payments/webhook',
      backUrls: {
        success: 'https://mercado.vercel.app/pedidos/x/resultado-pago',
        failure: 'https://mercado.vercel.app/pedidos/x/resultado-pago',
        pending: 'https://mercado.vercel.app/pedidos/x/resultado-pago',
      },
    });

    expect(creada).toEqual({
      id: 'pref-1',
      initPoint: expect.stringContaining('pref_id=pref-1'),
      sandboxInitPoint: expect.stringContaining('sandbox.mercadopago'),
    });
    expect(autorizacion).toBe(`Bearer ${TOKEN}`);
    expect(cuerpo.external_reference).toBe(PEDIDO);
    expect(cuerpo.auto_return).toBe('approved');
    expect(cuerpo.expires).toBe(true);
    expect(cuerpo.expiration_date_to).toBe('2026-11-29T15:30:00.000Z');
    expect(cuerpo.notification_url).toBe('https://api.ejemplo.pe/api/v1/payments/webhook');
    expect(cuerpo.items).toEqual([
      {
        id: 'sub-1',
        title: 'Puesto FRU-01 – 2 productos',
        quantity: 1,
        unit_price: 12.5,
        currency_id: 'PEN',
      },
      {
        id: 'sub-2',
        title: 'Puesto ABA-01 – 1 producto',
        quantity: 1,
        unit_price: 23.1,
        currency_id: 'PEN',
      },
      { id: 'envio', title: 'Envío', quantity: 1, unit_price: 5, currency_id: 'PEN' },
    ]);
  });

  it('FR-003 auto_return solo se envía con una URL de retorno https pública (localhost lo rechaza Mercado Pago)', async () => {
    expect(admiteAutoReturn('https://mercado.vercel.app/pedidos/x/resultado-pago')).toBe(true);
    expect(admiteAutoReturn('http://localhost:3000/pedidos/x/resultado-pago')).toBe(false);
    expect(admiteAutoReturn('https://localhost/x')).toBe(false);
    expect(admiteAutoReturn('basura')).toBe(false);
    let cuerpo: Record<string, unknown> = {};
    servidor.use(
      http.post(`${BASE}/checkout/preferences`, async ({ request }) => {
        cuerpo = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          id: 'p',
          init_point: 'https://a',
          sandbox_init_point: 'https://b',
        });
      }),
    );
    const local = 'http://localhost:3000/pedidos/x/resultado-pago';
    await pasarela.crearPreferencia({
      pedidoId: PEDIDO,
      items: [{ id: 'envio', titulo: 'Envío', precioCents: 500 }],
      expiraEn: new Date(),
      notificationUrl: 'https://api.ejemplo.pe/w',
      backUrls: { success: local, failure: local, pending: local },
    });
    expect(cuerpo).not.toHaveProperty('auto_return');
  });

  it('FR-006 obtenerPago mapea estado, monto en céntimos, moneda, referencia y fecha de aprobación', async () => {
    servidor.use(
      http.get(`${BASE}/v1/payments/777`, () =>
        HttpResponse.json({
          id: 777,
          status: 'approved',
          status_detail: 'accredited',
          transaction_amount: 40.6,
          currency_id: 'PEN',
          external_reference: PEDIDO,
          date_approved: '2026-11-29T15:00:00.000-05:00',
        }),
      ),
    );
    const pago = await pasarela.obtenerPago('777');
    expect(pago).toEqual({
      id: '777',
      status: 'approved',
      statusDetail: 'accredited',
      montoCents: 4060,
      moneda: 'PEN',
      referenciaExterna: PEDIDO,
      aprobadoEn: new Date('2026-11-29T20:00:00.000Z'),
    });
  });

  it('un estado desconocido del proveedor se guarda como "desconocido"', async () => {
    servidor.use(
      http.get(`${BASE}/v1/payments/778`, () =>
        HttpResponse.json({
          id: 778,
          status: 'inventado',
          transaction_amount: 1,
          currency_id: 'PEN',
        }),
      ),
    );
    expect((await pasarela.obtenerPago('778')).status).toBe('desconocido');
  });

  it('FR-010 buscarPagosPorReferencia consulta por external_reference', async () => {
    let referencia: string | null = null;
    servidor.use(
      http.get(`${BASE}/v1/payments/search`, ({ request }) => {
        referencia = new URL(request.url).searchParams.get('external_reference');
        return HttpResponse.json({
          paging: { total: 2, limit: 50, offset: 0 },
          results: [
            {
              id: 1,
              status: 'rejected',
              transaction_amount: 35,
              currency_id: 'PEN',
              external_reference: PEDIDO,
            },
            {
              id: 2,
              status: 'approved',
              transaction_amount: 35,
              currency_id: 'PEN',
              external_reference: PEDIDO,
            },
          ],
        });
      }),
    );
    const pagos = await pasarela.buscarPagosPorReferencia(PEDIDO);
    expect(referencia).toBe(PEDIDO);
    expect(pagos.map((p) => [p.id, p.status])).toEqual([
      ['1', 'rejected'],
      ['2', 'approved'],
    ]);
  });

  it('FR-015 reembolsar envía el monto decimal y X-Idempotency-Key', async () => {
    let cuerpo: Record<string, unknown> = {};
    let clave: string | null = null;
    servidor.use(
      http.post(`${BASE}/v1/payments/777/refunds`, async ({ request }) => {
        cuerpo = (await request.json()) as Record<string, unknown>;
        clave = request.headers.get('x-idempotency-key');
        return HttpResponse.json({ id: 9001, amount: 12.5, status: 'approved' });
      }),
    );
    const resultado = await pasarela.reembolsar({
      mpPaymentId: '777',
      montoCents: 1250,
      claveIdempotencia: 'clave-estable-1',
    });
    expect(resultado).toEqual({ mpRefundId: '9001' });
    expect(cuerpo).toEqual({ amount: 12.5 });
    expect(clave).toBe('clave-estable-1');
  });

  it('FR-018 un error del proveedor es PAGO_PROVEEDOR_NO_DISPONIBLE y no filtra el token ni su texto', async () => {
    servidor.use(
      http.get(`${BASE}/v1/payments/500`, () =>
        HttpResponse.json({ message: `detalle interno con ${TOKEN}` }, { status: 500 }),
      ),
    );
    const error = await pasarela.obtenerPago('500').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorDominio);
    expect((error as ErrorDominio).codigo).toBe('PAGO_PROVEEDOR_NO_DISPONIBLE');
    expect((error as ErrorDominio).message).not.toContain(TOKEN);
    expect((error as ErrorDominio).message).not.toContain('detalle interno');
  });

  it('FR-018 un 401 del proveedor también es PAGO_PROVEEDOR_NO_DISPONIBLE', async () => {
    servidor.use(http.get(`${BASE}/v1/payments/401`, () => HttpResponse.json({}, { status: 401 })));
    await expect(pasarela.obtenerPago('401')).rejects.toMatchObject({
      codigo: 'PAGO_PROVEEDOR_NO_DISPONIBLE',
    });
  });

  it('FR-018 una respuesta que no llega a tiempo es PAGO_PROVEEDOR_NO_DISPONIBLE (el tope por defecto es de 10 s)', async () => {
    // El tope de 10 s es el de producción (PAGO_TIMEOUT_MS); la prueba acorta el del adaptador para no depender
    // de esperar 10 s reales (que en una máquina cargada era la única prueba inestable).
    expect(PAGO_TIMEOUT_MS).toBe(10_000);
    servidor.use(
      http.get(`${BASE}/v1/payments/lento`, async () => {
        await new Promise((r) => setTimeout(r, 1_500));
        return HttpResponse.json({ id: 1 });
      }),
    );
    const inicio = Date.now();
    await expect(new MercadoPagoPasarela(TOKEN, 300).obtenerPago('lento')).rejects.toMatchObject({
      codigo: 'PAGO_PROVEEDOR_NO_DISPONIBLE',
    });
    expect(Date.now() - inicio).toBeLessThan(1_400);
  });
});

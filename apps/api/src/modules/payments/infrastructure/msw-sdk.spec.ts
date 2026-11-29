import { MercadoPagoConfig, Payment } from 'mercadopago';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

// T007c: demuestra que msw intercepta las llamadas reales del SDK `mercadopago` 3.6.2 (usa fetch nativo),
// sin salir a la red. Si esto falla hay que cambiar a nock antes de seguir (spec 008, research R9).
const servidor = setupServer();
beforeAll(() => servidor.listen({ onUnhandledRequest: 'error' }));
afterEach(() => servidor.resetHandlers());
afterAll(() => servidor.close());

describe('msw intercepta el SDK de Mercado Pago', () => {
  it('GET /v1/payments/{id} llega al manejador de msw con el token en la cabecera', async () => {
    let autorizacion: string | null = null;
    servidor.use(
      http.get('https://api.mercadopago.com/v1/payments/123', ({ request }) => {
        autorizacion = request.headers.get('authorization');
        return HttpResponse.json({
          id: 123,
          status: 'approved',
          currency_id: 'PEN',
          transaction_amount: 35.5,
          external_reference: 'pedido-1',
        });
      }),
    );
    const config = new MercadoPagoConfig({
      accessToken: 'TEST-token-falso',
      options: { timeout: 2000, maxRetries: 0 },
    });
    const pago = await new Payment(config).get({ id: '123' });
    expect(pago.status).toBe('approved');
    expect(pago.transaction_amount).toBe(35.5);
    expect(autorizacion).toBe('Bearer TEST-token-falso');
  });
});

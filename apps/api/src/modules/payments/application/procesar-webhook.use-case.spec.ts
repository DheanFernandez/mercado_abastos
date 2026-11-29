import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../../config/env.schema.js';
import { ProcesarWebhookUseCase } from './procesar-webhook.use-case.js';

const ctx = { ip: '203.0.113.1', requestId: 'req-1' } as never;

function crear() {
  const pagos = { registrarEventoWebhook: vi.fn(), marcarEventoProcesado: vi.fn() };
  const pasarela = { obtenerPago: vi.fn() };
  const auditoria = { registrar: vi.fn() };
  const aplicar = { ejecutar: vi.fn() };
  const caso = new ProcesarWebhookUseCase(
    pagos as never,
    pasarela as never,
    auditoria as never,
    { MP_WEBHOOK_SECRET: 'secreto' } as AppConfig,
    aplicar as never,
  );
  return { caso, pagos, pasarela, auditoria, aplicar };
}

describe('webhook de pagos: tipos que no son payment', () => {
  it.each(['merchant_order', 'topic_merchant_order_wh', 'plan', undefined])(
    'tipo %s → IGNORADO sin firma, sin consultar al proveedor ni tocar datos',
    async (tipo) => {
      const { caso, pagos, pasarela, auditoria, aplicar } = crear();
      const r = await caso.ejecutar(
        { xSignature: undefined, xRequestId: undefined, dataId: '123', tipo },
        ctx,
      );
      expect(r).toBe('IGNORADO');
      expect(pagos.registrarEventoWebhook).not.toHaveBeenCalled();
      expect(pasarela.obtenerPago).not.toHaveBeenCalled();
      expect(auditoria.registrar).not.toHaveBeenCalled();
      expect(aplicar.ejecutar).not.toHaveBeenCalled();
    },
  );

  it('tipo payment sin firma válida → 401 FIRMA_WEBHOOK_INVALIDA', async () => {
    const { caso } = crear();
    await expect(
      caso.ejecutar(
        { xSignature: undefined, xRequestId: undefined, dataId: '1', tipo: 'payment' },
        ctx,
      ),
    ).rejects.toMatchObject({ codigo: 'FIRMA_WEBHOOK_INVALIDA' });
  });
});

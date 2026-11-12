import type { AppConfig } from '../../../config/env.schema.js';
import { ErrorEnvioReintentable } from '../application/email-sender.port.js';
import { BrevoEmailSender } from './brevo-email-sender.js';

const config = {
  BREVO_API_KEY: 'xkeysib-clave-de-prueba',
  EMAIL_FROM: 'avisos@mercado.pe',
  EMAIL_FROM_NAME: 'Mercado de Abastos',
} as AppConfig;

const correo = {
  para: 'ana@mail.com',
  asunto: 'Activa tu cuenta',
  html: '<p>Hola</p>',
  texto: 'Hola',
};

describe('BrevoEmailSender', () => {
  it('R7 envía POST /v3/smtp/email con la cabecera api-key y el remitente configurado', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{"messageId":"m1"}', { status: 201 }));
    await new BrevoEmailSender(config, fetch).enviar(correo);

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'api-key': 'xkeysib-clave-de-prueba',
      'content-type': 'application/json',
      accept: 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      sender: { email: 'avisos@mercado.pe', name: 'Mercado de Abastos' },
      to: [{ email: 'ana@mail.com' }],
      subject: 'Activa tu cuenta',
      htmlContent: '<p>Hola</p>',
      textContent: 'Hola',
    });
  });

  it('R7 una respuesta no 2xx lanza un error reintentable', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response('{"code":"unauthorized","message":"Key not found"}', { status: 401 }),
      );

    const error = await new BrevoEmailSender(config, fetch).enviar(correo).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ErrorEnvioReintentable);
    expect((error as Error).message).toContain('401');
    expect((error as Error).message).not.toContain('xkeysib');
  });

  it('R7 un fallo de red también se propaga para reintentar', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));

    await expect(new BrevoEmailSender(config, fetch).enviar(correo)).rejects.toBeInstanceOf(
      ErrorEnvioReintentable,
    );
  });
});

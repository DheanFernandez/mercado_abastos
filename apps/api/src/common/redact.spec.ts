import { redactarValor, redactSecrets } from './redact.js';

const JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1MSIsInNpZCI6InMxIn0.c2lnbmF0dXJhLWRlLXBydWViYQ';

describe('redact', () => {
  it('sustituye URLs con credenciales', () => {
    expect(redactSecrets('falló postgres://user:clave@db:5432/x')).toBe('falló [redactado]');
  });

  it('FR-037 redacta Authorization, JWT, la cookie de refresh y pares clave=valor de secretos', () => {
    const texto = [
      `authorization: Bearer ${JWT}`,
      `token suelto ${JWT}`,
      'Cookie: __Secure-mr_rt=AbCdEf123_-xyz; otra=1',
      'set-cookie: mr_rt=QwErTy; Path=/api/v1/auth',
      '{"email":"ana@mail.com","password":"clave secreta","refreshToken":"rt-123"}',
      'currentPassword=clave1 newPassword=clave2 token=abc',
    ].join('\n');

    const redactado = redactSecrets(texto);

    for (const secreto of [
      JWT,
      'AbCdEf123_-xyz',
      'QwErTy',
      'clave secreta',
      'rt-123',
      'clave1',
      'clave2',
      'abc',
    ]) {
      expect(redactado).not.toContain(secreto);
    }
    expect(redactado).toContain('ana@mail.com');
    expect(redactado).toContain('otra=1');
  });

  it('FR-037 redacta en objetos las claves password, token, refreshToken, cookie, authorization y set-cookie', () => {
    const redactado = redactarValor({
      email: 'ana@mail.com',
      password: 'x',
      headers: {
        authorization: `Bearer ${JWT}`,
        'set-cookie': ['mr_rt=1'],
        cookie: 'a=b',
        host: 'api',
      },
      lista: [{ refreshToken: 'r' }, `Bearer ${JWT}`],
    });

    expect(redactado).toEqual({
      email: 'ana@mail.com',
      password: '[redactado]',
      headers: {
        authorization: '[redactado]',
        'set-cookie': '[redactado]',
        cookie: '[redactado]',
        host: 'api',
      },
      lista: [{ refreshToken: '[redactado]' }, 'Bearer [redactado]'],
    });
  });
});

describe('redactSecrets: tokens de Mercado Pago', () => {
  it('oculta APP_USR-… y TEST-… aunque no lleven nombre de clave', () => {
    const texto = redactSecrets(
      'falló con TEST-1234567890123456-abcdef y APP_USR-9999999999999999-xyz',
    );
    expect(texto).not.toContain('1234567890123456');
    expect(texto).not.toContain('9999999999999999');
  });
});

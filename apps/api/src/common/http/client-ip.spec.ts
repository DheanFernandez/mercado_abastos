import { ipDelCliente } from './client-ip.js';

const SECRETO = 's'.repeat(40);

const peticion = (headers: Record<string, string>, ip = '10.0.0.7') => ({ ip, headers });

describe('ipDelCliente', () => {
  it('R3 usa x-real-ip solo si x-origin-secret coincide', () => {
    const req = peticion({ 'x-origin-secret': SECRETO, 'x-real-ip': '181.65.10.20' });

    expect(ipDelCliente(req, SECRETO)).toBe('181.65.10.20');
  });

  it('R3 sin secreto válido usa la IP del proxy de Render', () => {
    const falsificada = { 'x-real-ip': '1.2.3.4' };

    expect(ipDelCliente(peticion(falsificada), SECRETO)).toBe('10.0.0.7');
    expect(ipDelCliente(peticion({ ...falsificada, 'x-origin-secret': 'otro' }), SECRETO)).toBe(
      '10.0.0.7',
    );
    expect(
      ipDelCliente(peticion({ ...falsificada, 'x-origin-secret': `${SECRETO}x` }), SECRETO),
    ).toBe('10.0.0.7');
    // Sin ORIGIN_SECRET configurado nunca se confía en la cabecera.
    expect(ipDelCliente(peticion({ ...falsificada, 'x-origin-secret': '' }), undefined)).toBe(
      '10.0.0.7',
    );
  });

  it('R3 ignora una x-real-ip que no es una IP y normaliza IPv4 mapeada en IPv6', () => {
    const req = peticion(
      { 'x-origin-secret': SECRETO, 'x-real-ip': 'no-es-ip' },
      '::ffff:10.0.0.9',
    );

    expect(ipDelCliente(req, SECRETO)).toBe('10.0.0.9');
    expect(ipDelCliente(peticion({}, ''), SECRETO)).toBeNull();
  });
});

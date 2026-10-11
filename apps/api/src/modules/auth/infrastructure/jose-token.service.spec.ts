import { decodeJwt, decodeProtectedHeader, SignJWT, UnsecuredJWT } from 'jose';
import type { AppConfig } from '../../../config/env.schema.js';
import { JoseTokenService } from './jose-token.service.js';

const SECRETO = 'x'.repeat(40);
const config = { JWT_SECRET: SECRETO, AUTH_ACCESS_TTL_SECONDS: 900 } as AppConfig;
const claims = {
  usuarioId: '0b5d8f0e-1d1c-4c63-9c55-1f5a7b9f1a11',
  sesionId: '6f1c2c8e-3f7a-4b5e-9a10-2d3e4f5a6b7c',
  rol: 'COMERCIANTE' as const,
};

function crearServicio() {
  let ahora = new Date('2026-10-11T12:00:00Z');
  const reloj = { ahora: () => ahora };
  const servicio = new JoseTokenService(config, reloj);
  return { servicio, avanzar: (ms: number) => (ahora = new Date(ahora.getTime() + ms)) };
}

const firmaAjena = (cambios: { secreto?: string; aud?: string; iss?: string; exp?: number }) => {
  const iat = Math.floor(new Date('2026-10-11T12:00:00Z').getTime() / 1000);
  return new SignJWT({ sid: claims.sesionId, role: claims.rol })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.usuarioId)
    .setIssuedAt(iat)
    .setExpirationTime(cambios.exp ?? iat + 900)
    .setAudience(cambios.aud ?? 'mercado-web')
    .setIssuer(cambios.iss ?? 'mercado-api')
    .sign(new TextEncoder().encode(cambios.secreto ?? SECRETO));
};

describe('JoseTokenService', () => {
  it('R2 firma HS256 con sub, sid, role, aud mercado-web e iss mercado-api y 15 min', async () => {
    const { servicio } = crearServicio();
    const { token, expiraEnSegundos } = await servicio.firmar(claims);

    expect(expiraEnSegundos).toBe(900);
    expect(decodeProtectedHeader(token)).toMatchObject({ alg: 'HS256', typ: 'JWT' });
    const payload = decodeJwt(token);
    expect(payload).toMatchObject({
      sub: claims.usuarioId,
      sid: claims.sesionId,
      role: 'COMERCIANTE',
      aud: 'mercado-web',
      iss: 'mercado-api',
    });
    expect(payload.exp! - payload.iat!).toBe(900);
    await expect(servicio.verificar(token)).resolves.toEqual(claims);
  });

  it('R2 rechaza firma, aud, iss o exp inválidos', async () => {
    const { servicio, avanzar } = crearServicio();

    expect(await servicio.verificar(await firmaAjena({}))).toEqual(claims);
    expect(await servicio.verificar(await firmaAjena({ secreto: 'y'.repeat(40) }))).toBeNull();
    expect(await servicio.verificar(await firmaAjena({ aud: 'otra-app' }))).toBeNull();
    expect(await servicio.verificar(await firmaAjena({ iss: 'otro-emisor' }))).toBeNull();
    expect(
      await servicio.verificar(
        new UnsecuredJWT({ sid: claims.sesionId, role: claims.rol })
          .setSubject(claims.usuarioId)
          .setAudience('mercado-web')
          .setIssuer('mercado-api')
          .encode(),
      ),
    ).toBeNull();
    expect(await servicio.verificar('no-es-un-jwt')).toBeNull();

    const { token } = await servicio.firmar(claims);
    avanzar(899_000);
    expect(await servicio.verificar(token)).toEqual(claims);
    avanzar(2_000);
    expect(await servicio.verificar(token)).toBeNull();
  });

  it('R2 rechaza un token sin sid o con un rol desconocido', async () => {
    const { servicio } = crearServicio();
    const iat = Math.floor(new Date('2026-10-11T12:00:00Z').getTime() / 1000);
    const firmar = (payload: Record<string, unknown>) =>
      new SignJWT(payload)
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(claims.usuarioId)
        .setIssuedAt(iat)
        .setExpirationTime(iat + 900)
        .setAudience('mercado-web')
        .setIssuer('mercado-api')
        .sign(new TextEncoder().encode(SECRETO));

    expect(await servicio.verificar(await firmar({ role: 'ADMIN' }))).toBeNull();
    expect(
      await servicio.verificar(await firmar({ sid: claims.sesionId, role: 'ROOT' })),
    ).toBeNull();
  });
});

import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { CACHE_CONTROL_PUBLICO, CachePublicaInterceptor } from './cache-publica.js';

function contexto(cabeceras: Record<string, string>): ExecutionContext {
  const res = { setHeader: (k: string, v: string) => (cabeceras[k] = v) };
  return { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ExecutionContext;
}

describe('CachePublicaInterceptor (research R10)', () => {
  it('FR-001 una respuesta correcta lleva Cache-Control público de 60 s', async () => {
    const cabeceras: Record<string, string> = { 'Cache-Control': 'no-store' };
    const handler: CallHandler = { handle: () => of({ ok: true }) };
    await firstValueFrom(new CachePublicaInterceptor().intercept(contexto(cabeceras), handler));
    expect(cabeceras['Cache-Control']).toBe(CACHE_CONTROL_PUBLICO);
    expect(CACHE_CONTROL_PUBLICO).toBe('public, max-age=60');
  });

  it('FR-001 un error nunca se cachea: la cabecera no cambia', async () => {
    const cabeceras: Record<string, string> = { 'Cache-Control': 'no-store' };
    const handler: CallHandler = { handle: () => throwError(() => new Error('404')) };
    await expect(
      firstValueFrom(new CachePublicaInterceptor().intercept(contexto(cabeceras), handler)),
    ).rejects.toThrow('404');
    expect(cabeceras['Cache-Control']).toBe('no-store');
  });
});

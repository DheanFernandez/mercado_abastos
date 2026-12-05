import type { CallHandler, ExecutionContext } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { firstValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { CatalogoCache, TTL_CATALOGO_SEGUNDOS } from './catalogo-cache.js';
import { CACHE_CONTROL_PUBLICO, CachePublicaInterceptor, claveCanonica } from './cache-publica.js';
import { InvalidarCatalogoInterceptor } from './invalidar-catalogo.js';

/** Redis en memoria con solo los comandos que usa CatalogoCache. */
function redisFalso() {
  const datos = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  const ttls = new Map<string, number>();
  const redis = {
    get: vi.fn(async (k: string) => datos.get(k) ?? null),
    smembers: vi.fn(async (k: string) => [...(sets.get(k) ?? [])]),
    del: vi.fn(async (...ks: string[]) => {
      for (const k of ks) {
        datos.delete(k);
        sets.delete(k);
      }
      return ks.length;
    }),
    multi: () => {
      const cola: Array<() => void> = [];
      const m = {
        set: (k: string, v: string, _ex: string, ttl: number) => (
          cola.push(() => (datos.set(k, v), ttls.set(k, ttl))),
          m
        ),
        sadd: (k: string, v: string) => (
          cola.push(() => sets.set(k, (sets.get(k) ?? new Set()).add(v))),
          m
        ),
        expire: () => m,
        exec: async () => (cola.forEach((f) => f()), []),
      };
      return m;
    },
  };
  return { redis: redis as unknown as Redis, datos, ttls, mocks: redis };
}

function contexto(
  req: { method?: string; originalUrl?: string },
  cabeceras: Record<string, string>,
): ExecutionContext {
  const res = { setHeader: (k: string, v: string) => (cabeceras[k] = v) };
  return {
    switchToHttp: () => ({ getRequest: () => ({ method: 'GET', ...req }), getResponse: () => res }),
  } as unknown as ExecutionContext;
}

describe('CachePublicaInterceptor (cache-aside del catálogo)', () => {
  it('Cache-Control público con s-maxage=60 y stale-while-revalidate=120', () => {
    expect(CACHE_CONTROL_PUBLICO).toBe('public, s-maxage=60, stale-while-revalidate=120');
  });

  it('primera petición MISS (va al handler y guarda 60 s); la segunda HIT sin tocar el handler', async () => {
    const { redis, ttls } = redisFalso();
    const interceptor = new CachePublicaInterceptor(new CatalogoCache(redis));
    const handle = vi.fn(() => of({ items: [1, 2] }));

    const c1: Record<string, string> = { 'Cache-Control': 'no-store' };
    const r1 = await firstValueFrom(
      interceptor.intercept(contexto({ originalUrl: '/api/v1/marketplace/products?q=a' }, c1), {
        handle,
      }),
    );
    await new Promise((r) => setImmediate(r));
    expect(c1['X-Cache']).toBe('MISS');
    expect(c1['Cache-Control']).toBe(CACHE_CONTROL_PUBLICO);
    expect(ttls.get('cat:/api/v1/marketplace/products?q=a')).toBe(TTL_CATALOGO_SEGUNDOS);

    const c2: Record<string, string> = { 'Cache-Control': 'no-store' };
    const r2 = await firstValueFrom(
      interceptor.intercept(contexto({ originalUrl: '/api/v1/marketplace/products?q=a' }, c2), {
        handle,
      }),
    );
    expect(c2['X-Cache']).toBe('HIT');
    expect(c2['Cache-Control']).toBe(CACHE_CONTROL_PUBLICO);
    expect(r2).toEqual(r1);
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('un error nunca se cachea ni cambia la cabecera', async () => {
    const { redis, datos } = redisFalso();
    const interceptor = new CachePublicaInterceptor(new CatalogoCache(redis));
    const cabeceras: Record<string, string> = { 'Cache-Control': 'no-store' };
    const handler: CallHandler = { handle: () => throwError(() => new Error('404')) };
    await expect(
      firstValueFrom(interceptor.intercept(contexto({ originalUrl: '/x' }, cabeceras), handler)),
    ).rejects.toThrow('404');
    expect(cabeceras['Cache-Control']).toBe('no-store');
    expect(cabeceras['X-Cache']).toBeUndefined();
    expect(datos.size).toBe(0);
  });

  it('principio V: con Redis caído responde desde el handler sin fallar', async () => {
    const roto = {
      get: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      multi: vi.fn(() => {
        throw new Error('ECONNREFUSED');
      }),
    } as unknown as Redis;
    const interceptor = new CachePublicaInterceptor(new CatalogoCache(roto));
    const cabeceras: Record<string, string> = {};
    const r = await firstValueFrom(
      interceptor.intercept(contexto({ originalUrl: '/x' }, cabeceras), {
        handle: () => of({ ok: 1 }),
      }),
    );
    expect(r).toEqual({ ok: 1 });
  });
});

describe('CATALOGO_CACHE=off', () => {
  it('responde X-Cache: BYPASS, no toca Redis y deja el Cache-Control tal cual', async () => {
    const { redis, datos, mocks } = redisFalso();
    const interceptor = new CachePublicaInterceptor(new CatalogoCache(redis, false));
    const handle = vi.fn(() => of({ items: [1] }));
    const cabeceras: Record<string, string> = { 'Cache-Control': 'no-store' };
    for (let i = 0; i < 2; i++) {
      await firstValueFrom(
        interceptor.intercept(contexto({ originalUrl: '/x' }, cabeceras), { handle }),
      );
    }
    await new Promise((r) => setImmediate(r));
    expect(cabeceras['X-Cache']).toBe('BYPASS');
    expect(cabeceras['Cache-Control']).toBe('no-store');
    expect(handle).toHaveBeenCalledTimes(2);
    expect(mocks.get).not.toHaveBeenCalled();
    expect(datos.size).toBe(0);
  });
});

describe('Invalidación de la caché del catálogo', () => {
  const llenar = async (cache: CatalogoCache) => {
    await cache.guardar('/api/v1/marketplace/categories', '[]');
    await cache.guardar('/api/v1/marketplace/products', '{}');
  };

  it('CatalogoCache.invalidar borra todas las claves y el índice', async () => {
    const { redis, datos } = redisFalso();
    const cache = new CatalogoCache(redis);
    await llenar(cache);
    expect(datos.size).toBe(2);
    expect(await cache.invalidar()).toBe(2);
    expect(datos.size).toBe(0);
    expect(await cache.leer('/api/v1/marketplace/products')).toBeNull();
  });

  it.each(['POST', 'PATCH', 'PUT', 'DELETE'])(
    'un %s correcto invalida la caché',
    async (method) => {
      const { redis, datos } = redisFalso();
      const cache = new CatalogoCache(redis);
      await llenar(cache);
      const i = new InvalidarCatalogoInterceptor(cache);
      const r = await firstValueFrom(
        i.intercept(contexto({ method }, {}), { handle: () => of({ id: 'p1' }) }),
      );
      expect(r).toEqual({ id: 'p1' });
      expect(datos.size).toBe(0);
    },
  );

  it('un GET no invalida', async () => {
    const { redis, datos } = redisFalso();
    const cache = new CatalogoCache(redis);
    await llenar(cache);
    const i = new InvalidarCatalogoInterceptor(cache);
    await firstValueFrom(i.intercept(contexto({ method: 'GET' }, {}), { handle: () => of([]) }));
    expect(datos.size).toBe(2);
  });

  it('una escritura fallida no invalida (no cambió nada)', async () => {
    const { redis, datos } = redisFalso();
    const cache = new CatalogoCache(redis);
    await llenar(cache);
    const i = new InvalidarCatalogoInterceptor(cache);
    await expect(
      firstValueFrom(
        i.intercept(contexto({ method: 'POST' }, {}), {
          handle: () => throwError(() => new Error('409')),
        }),
      ),
    ).rejects.toThrow('409');
    expect(datos.size).toBe(2);
  });

  it('con Redis caído la escritura igual responde', async () => {
    const roto = { smembers: vi.fn().mockRejectedValue(new Error('x')) } as unknown as Redis;
    const i = new InvalidarCatalogoInterceptor(new CatalogoCache(roto));
    const r = await firstValueFrom(
      i.intercept(contexto({ method: 'POST' }, {}), { handle: () => of({ ok: 1 }) }),
    );
    expect(r).toEqual({ ok: 1 });
  });
});

describe('claveCanonica (spec 011: misma consulta, misma entrada de caché)', () => {
  it('ordena los parámetros por nombre y valor', () => {
    expect(
      claveCanonica('/api/v1/marketplace/products?orden=nombre&q=tomate&categoria=frutas'),
    ).toBe('/api/v1/marketplace/products?categoria=frutas&orden=nombre&q=tomate');
    expect(claveCanonica('/x?q=a&orden=nombre')).toBe(claveCanonica('/x?orden=nombre&q=a'));
  });
  it('sin parámetros no cambia; un "?" suelto se normaliza', () => {
    expect(claveCanonica('/api/v1/marketplace/categories')).toBe('/api/v1/marketplace/categories');
    expect(claveCanonica('/x?')).toBe('/x');
  });
  it('conserva los valores con "=" y distingue consultas distintas', () => {
    expect(claveCanonica('/x?b=1=2&a=3')).toBe('/x?a=3&b=1=2');
    expect(claveCanonica('/x?q=a')).not.toBe(claveCanonica('/x?q=b'));
  });
});

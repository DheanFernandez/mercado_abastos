import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import request from 'supertest';
import { ConfigValidationError } from '../src/config/env.schema.js';
import {
  borrarCookieRefresh,
  ponerCookieRefresh,
} from '../src/modules/auth/presentation/cookies.js';
import { Publico } from '../src/modules/auth/presentation/decorators/publico.decorator.js';
import { emailUnico } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

/**
 * Spec 013. FR-001: `HTTP_ADAPTER=fastify` solo arranca con `ENTORNO_CARGA=true`. FR-002: la cookie de refresh es
 * la misma con Express (maxAge en ms) y con @fastify/cookie (maxAge en s). Cada prueba fija el adaptador con `env`,
 * así que el archivo da lo mismo en la batería con Express que en la de `HTTP_ADAPTER=fastify ENTORNO_CARGA=true`.
 */

const EXPRESS = { HTTP_ADAPTER: 'express' };
const FASTIFY = { HTTP_ADAPTER: 'fastify', ENTORNO_CARGA: 'true' };
/** COOKIE_SECURE=true es el valor por defecto (y el de producción): nombre `__Secure-mr_rt` y atributo Secure. */
const CONFIG_COOKIE = { COOKIE_SECURE: true };

// Ruta solo de prueba: pone la cookie con un vencimiento a `ms` milisegundos de ahora, o la borra.
@Controller('prueba-cookies')
class RutaCookies {
  @Publico()
  @Get('poner')
  poner(@Query('ms') ms: string, @Res({ passthrough: true }) res: Response) {
    const ahora = new Date();
    ponerCookieRefresh(
      res,
      CONFIG_COOKIE,
      'valor-de-prueba',
      new Date(ahora.getTime() + Number(ms)),
      ahora,
    );
    return { ok: true };
  }

  @Publico()
  @Get('borrar')
  borrar(@Res({ passthrough: true }) res: Response) {
    borrarCookieRefresh(res, CONFIG_COOKIE);
    return { ok: true };
  }
}

interface CookieLeida {
  nombre: string;
  valor: string;
  /** Atributos con el nombre en minúsculas; los que no llevan valor (HttpOnly, Secure) quedan con ''. */
  atributos: Record<string, string>;
}

/** Lee la única cabecera Set-Cookie de la respuesta. */
function leerCookie(respuesta: request.Response): CookieLeida {
  const cabeceras = respuesta.headers['set-cookie'] as unknown as string[] | undefined;
  expect(cabeceras).toHaveLength(1);
  const [par, ...resto] = cabeceras![0]!.split(';').map((parte) => parte.trim());
  const igual = par!.indexOf('=');
  const atributos: Record<string, string> = {};
  for (const atributo of resto) {
    const i = atributo.indexOf('=');
    if (i === -1) atributos[atributo.toLowerCase()] = '';
    else atributos[atributo.slice(0, i).toLowerCase()] = atributo.slice(i + 1);
  }
  return { nombre: par!.slice(0, igual), valor: par!.slice(igual + 1), atributos };
}

function sin(atributos: Record<string, string>, ...claves: string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(atributos).filter(([clave]) => !claves.includes(clave)));
}

describe('FR-001 (spec 013) arranque según HTTP_ADAPTER y ENTORNO_CARGA', () => {
  async function comprobarArranque(env: Record<string, string>, tipo: 'express' | 'fastify') {
    const t = await crearAppPrueba({ env });
    try {
      expect(t.app.getHttpAdapter().getType()).toBe(tipo);
      await request(t.http).get('/health').expect(200);
    } finally {
      await t.cerrar();
    }
  }

  it('FR-001 HTTP_ADAPTER=fastify sin ENTORNO_CARGA=true no arranca y el error explica por qué', async () => {
    for (const ENTORNO_CARGA of ['', 'false']) {
      const error: unknown = await crearAppPrueba({
        env: { HTTP_ADAPTER: 'fastify', ENTORNO_CARGA },
      }).then(
        async (t) => {
          await t.cerrar();
          return null;
        },
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(ConfigValidationError);
      expect((error as ConfigValidationError).problems).toEqual([
        'HTTP_ADAPTER: fastify solo se permite en el entorno de carga local, que se declara con ENTORNO_CARGA=true ' +
          '(lo trae .env.load); en cualquier otro entorno quita HTTP_ADAPTER o usa express',
      ]);
    }
  });

  it('FR-001 HTTP_ADAPTER=fastify con ENTORNO_CARGA=true arranca con Fastify', async () => {
    await comprobarArranque(FASTIFY, 'fastify');
  });

  it('FR-001 con HTTP_ADAPTER=express o sin la variable arranca con Express, como siempre', async () => {
    await comprobarArranque({ HTTP_ADAPTER: 'express', ENTORNO_CARGA: '' }, 'express');
    await comprobarArranque({ HTTP_ADAPTER: '', ENTORNO_CARGA: '' }, 'express');
    await comprobarArranque({ HTTP_ADAPTER: 'express', ENTORNO_CARGA: 'true' }, 'express');
  });
});

describe('FR-002 (spec 013) cookie de refresh con Express y con Fastify', () => {
  let express: AppPrueba;
  let fastify: AppPrueba;

  beforeAll(async () => {
    express = await crearAppPrueba({ env: EXPRESS, controladores: [RutaCookies] });
    fastify = await crearAppPrueba({ env: FASTIFY, controladores: [RutaCookies] });
    expect(express.app.getHttpAdapter().getType()).toBe('express');
    expect(fastify.app.getHttpAdapter().getType()).toBe('fastify');
    await express.limpiar();
  });

  afterAll(async () => {
    await express?.cerrar();
    await fastify?.cerrar();
  });

  /** Pone la cookie con cada adaptador y devuelve lo leído y el intervalo en que se hizo la petición. */
  async function ponerConCadaAdaptador(ms: number) {
    const leidas: { cookie: CookieLeida; antes: number; despues: number }[] = [];
    for (const t of [express, fastify]) {
      const antes = Date.now();
      const respuesta = await request(t.http)
        .get(`/api/v1/prueba-cookies/poner?ms=${ms}`)
        .expect(200);
      leidas.push({ cookie: leerCookie(respuesta), antes, despues: Date.now() });
    }
    return leidas;
  }

  it.each([
    { caso: '30 días y 999 ms (se trunca, no se redondea)', ms: 2_592_000_999, maxAge: '2592000' },
    { caso: '1,5 s', ms: 1_500, maxAge: '1' },
    { caso: 'vencimiento ya pasado', ms: -5_000, maxAge: '0' },
  ])(
    'FR-002 $caso: el mismo Max-Age (s) y los mismos atributos con los dos adaptadores',
    async ({ ms, maxAge }) => {
      const esperado = {
        'max-age': maxAge,
        path: '/api/v1/auth',
        httponly: '',
        secure: '',
        samesite: 'Lax',
      };
      const restante = Math.max(0, ms);
      for (const { cookie, antes, despues } of await ponerConCadaAdaptador(ms)) {
        expect(cookie.nombre).toBe('__Secure-mr_rt');
        expect(cookie.valor).toBe('valor-de-prueba');
        // Mismo conjunto de atributos (sin Domain ni otros) y el Max-Age en SEGUNDOS, no en milisegundos.
        expect(sin(cookie.atributos, 'expires')).toEqual(esperado);
        // Expires = ahora + lo que queda (la cabecera lleva segundos: se admite 1 s de truncado).
        const expires = Date.parse(cookie.atributos.expires!);
        expect(expires).toBeGreaterThanOrEqual(antes + restante - 1000);
        expect(expires).toBeLessThanOrEqual(despues + restante);
      }
    },
  );

  it('FR-002 borrar: las dos caducan la cookie (Expires en 1970) con los mismos atributos', async () => {
    const borradas: CookieLeida[] = [];
    for (const t of [express, fastify]) {
      const respuesta = await request(t.http).get('/api/v1/prueba-cookies/borrar').expect(200);
      borradas.push(leerCookie(respuesta));
    }
    for (const cookie of borradas) {
      expect(cookie.nombre).toBe('__Secure-mr_rt');
      expect(cookie.valor).toBe('');
      expect(Date.parse(cookie.atributos.expires!)).toBe(0);
      // Express no pone Max-Age al borrar; @fastify/cookie pone Max-Age=0. Las dos borran la cookie en el acto.
      expect([undefined, '0']).toContain(cookie.atributos['max-age']);
      expect(sin(cookie.atributos, 'max-age')).toEqual({
        path: '/api/v1/auth',
        expires: cookie.atributos.expires,
        httponly: '',
        secure: '',
        samesite: 'Lax',
      });
    }
  });

  it('FR-002 registro real: la misma cookie de sesión con Express y con Fastify', async () => {
    const leidas: { cookie: CookieLeida; recibida: number }[] = [];
    for (const t of [express, fastify]) {
      const respuesta = await request(t.http)
        .post('/api/v1/auth/register')
        .set(desdeIp(ipAleatoria()))
        .send({
          name: 'Ana Quispe',
          email: emailUnico('adaptador'),
          phone: '987 654 321',
          password: 'contraseña muy segura 😀',
        })
        .expect(201);
      leidas.push({ cookie: leerCookie(respuesta), recibida: Date.now() });
    }
    const [conExpress, conFastify] = leidas;
    for (const { cookie, recibida } of leidas) {
      expect(cookie.nombre).toBe('__Secure-mr_rt');
      expect(cookie.valor).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(cookie.atributos['max-age']).toMatch(/^259(1|2)\d{3}$/);
      const maxAgeMs = Number(cookie.atributos['max-age']) * 1000;
      expect(Math.abs(Date.parse(cookie.atributos.expires!) - (recibida + maxAgeMs))).toBeLessThan(
        3000,
      );
    }
    expect(sin(conFastify!.cookie.atributos, 'expires', 'max-age')).toEqual(
      sin(conExpress!.cookie.atributos, 'expires', 'max-age'),
    );
    expect(
      Math.abs(
        Number(conExpress!.cookie.atributos['max-age']) -
          Number(conFastify!.cookie.atributos['max-age']),
      ),
    ).toBeLessThanOrEqual(1);
  });
});

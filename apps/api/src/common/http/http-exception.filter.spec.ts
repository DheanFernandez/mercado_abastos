import { HttpException, Logger, NotFoundException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { AppException } from './app-exception.js';
import { HttpExceptionFilter } from './http-exception.filter.js';

function contexto(url: string) {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    headersSent: false,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ originalUrl: url }) }),
  } as unknown as ArgumentsHost;
  return { res, host };
}

describe('HttpExceptionFilter', () => {
  const filtro = new HttpExceptionFilter();

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  it('ADR-004 responde { statusCode, code, message, details? }', () => {
    const { res, host } = contexto('/api/v1/auth/login');
    filtro.catch(
      new AppException('CUENTA_BLOQUEADA_TEMPORALMENTE', 'Intenta más tarde.', {
        details: { reintentarEn: 60 },
        headers: { 'Retry-After': '60' },
      }),
      host,
    );

    expect(res.statusCode).toBe(429);
    expect(res.body).toEqual({
      statusCode: 429,
      code: 'CUENTA_BLOQUEADA_TEMPORALMENTE',
      message: 'Intenta más tarde.',
      details: { reintentarEn: 60 },
    });
    expect(res.headers['Retry-After']).toBe('60');

    const sinDetalles = contexto('/api/v1/users/x');
    filtro.catch(new NotFoundException(), sinDetalles.host);
    expect(sinDetalles.res.statusCode).toBe(404);
    expect(sinDetalles.res.body).toEqual({
      statusCode: 404,
      code: 'NO_ENCONTRADO',
      message: expect.any(String),
    });
  });

  it('FR-041 un error inesperado no expone detalles técnicos', () => {
    const { res, host } = contexto('/api/v1/auth/register');
    filtro.catch(new Error('connect ECONNREFUSED postgres://user:clave@db:5432'), host);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      statusCode: 500,
      code: 'ERROR_INTERNO',
      message: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
    });
    expect(JSON.stringify(res.body)).not.toMatch(/ECONNREFUSED|postgres|clave/);
  });

  it('fuera de /api/v1 conserva la respuesta de la excepción (GET /health/ready)', () => {
    const { res, host } = contexto('/health/ready');
    const cuerpo = { status: 'error', checks: {} };
    filtro.catch(new HttpException(cuerpo, 503), host);

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual(cuerpo);
  });
});

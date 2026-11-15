import { NextResponse, type NextRequest } from 'next/server';

/**
 * Reenvía `/api/*` a la API (Render) con el secreto compartido: con él la API confía en `x-real-ip`
 * (la IP real del cliente que pone Vercel). El navegador solo habla con el origen de la web, así que
 * la cookie de refresh es del mismo sitio. Se hace aquí y no en `rewrites` para poder añadir la cabecera.
 */
export function proxy(request: NextRequest) {
  const origen = process.env.API_ORIGIN ?? 'http://127.0.0.1:4000';
  const destino = new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, origen);

  const cabeceras = new Headers(request.headers);
  const secreto = process.env.ORIGIN_SECRET;
  if (secreto) cabeceras.set('x-origin-secret', secreto);
  else cabeceras.delete('x-origin-secret');

  return NextResponse.rewrite(destino, { request: { headers: cabeceras } });
}

export const config = { matcher: '/api/:path*' };

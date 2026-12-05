import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import type { NextConfig } from 'next';

// Hosts extra que pueden pedir recursos al servidor de desarrollo (p. ej. la IP de la PC en la red
// local, para probar desde el celular). Solo nombres de host, separados por coma. Vacío → ninguno.
function origenesDev(): string[] {
  return (process.env.DEV_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origen) => origen.trim())
    .filter((origen) => origen !== '');
}

export default function config(phase: string): NextConfig {
  return {
    // Solo en `next dev`: en build y producción no se lee la variable.
    allowedDevOrigins: phase === PHASE_DEVELOPMENT_SERVER ? origenesDev() : [],
    cacheComponents: true,
    partialPrefetching: true,
    turbopack: {
      rules: {
        '*.css': {
          loaders: ['@tailwindcss/turbopack'],
          as: '*.css',
        },
      },
    },
    // Spec 011: "Tiendas" y "Buscar" se unieron en el catálogo. La query (`q`, `categoria`…) se conserva sola.
    async redirects() {
      return [
        { source: '/tiendas', destination: '/catalogo', permanent: false },
        { source: '/buscar', destination: '/catalogo', permanent: false },
      ];
    },
    // Los enlaces de restablecer y activar llevan el token en el fragmento (#t=): sin Referer, nunca sale de aquí.
    async headers() {
      return ['/restablecer', '/activar'].map((source) => ({
        source,
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      }));
    },
  };
}

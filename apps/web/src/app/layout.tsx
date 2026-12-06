import type { Metadata, Viewport } from 'next';
import { Manrope } from 'next/font/google';
import { Suspense } from 'react';
import { AsistenteIa } from '@/components/ai/asistente-ia';
import { CabeceraGlobal } from '@/components/layout/cabecera-global';
import { PieDePagina } from '@/components/layout/pie-de-pagina';
import { AuthProvider } from '@/lib/auth/auth-provider';
import './globals.css';

// Cuatro pesos: 400 (regular), 500 (medio), 700 (negrita) y 800 (extranegrita).
const manrope = Manrope({
  variable: '--font-manrope',
  subsets: ['latin'],
  weight: ['400', '500', '700', '800'],
});

export const metadata: Metadata = {
  title: { default: 'AyacuchoMarket', template: '%s · AyacuchoMarket' },
  description: 'Compra en varios puestos del mercado con un solo carrito.',
  applicationName: 'AyacuchoMarket',
  icons: {
    icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico' }],
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: { capable: true, title: 'AyacuchoMarket', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0f172a',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="es" className={`${manrope.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-superficie text-texto">
        <AuthProvider>
          <Suspense fallback={<div aria-hidden="true" className="h-16 border-b border-borde" />}>
            <CabeceraGlobal />
          </Suspense>
          {children}
          <PieDePagina />
          <Suspense fallback={null}>
            <AsistenteIa />
          </Suspense>
        </AuthProvider>
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { Suspense } from 'react';
import { AsistenteIa } from '@/components/ai/asistente-ia';
import { BotonVolver } from '@/components/marca/boton-volver';
import { NavRol } from '@/components/nav-rol';
import { AuthProvider } from '@/lib/auth/auth-provider';
import './globals.css';

// Dos pesos: 400 (regular) y 600 (semibold).
const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  weight: ['400', '600'],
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
  themeColor: '#111827',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="es" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-background text-texto">
        <AuthProvider>
          <NavRol />
          <Suspense fallback={null}>
            <BotonVolver />
          </Suspense>
          {children}
          <Suspense fallback={null}>
            <AsistenteIa />
          </Suspense>
        </AuthProvider>
      </body>
    </html>
  );
}

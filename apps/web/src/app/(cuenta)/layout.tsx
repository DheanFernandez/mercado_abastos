import type { ReactNode } from 'react';
import { RutaProtegida } from '@/components/acceso';

/** Rutas de cuenta: cualquier usuario con sesión (FR-033). */
export default function LayoutCuenta({ children }: { children: ReactNode }) {
  return <RutaProtegida>{children}</RutaProtegida>;
}

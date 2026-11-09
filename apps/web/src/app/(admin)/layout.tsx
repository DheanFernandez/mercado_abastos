import { Rol } from '@mercado/shared';
import type { ReactNode } from 'react';
import { RutaProtegida } from '@/components/acceso';

/** Rutas de administración: solo ADMIN; otro rol ve la pantalla 403 (la API también lo exige). */
export default function LayoutAdmin({ children }: { children: ReactNode }) {
  return <RutaProtegida roles={[Rol.ADMIN]}>{children}</RutaProtegida>;
}

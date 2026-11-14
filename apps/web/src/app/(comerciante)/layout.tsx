import { Rol } from '@mercado/shared';
import type { ReactNode } from 'react';
import { RutaProtegida } from '@/components/acceso';

/** Mi puesto y mi tienda: solo COMERCIANTE; otro rol ve la pantalla 403 (la API también lo exige). */
export default function LayoutComerciante({ children }: { children: ReactNode }) {
  return <RutaProtegida roles={[Rol.COMERCIANTE]}>{children}</RutaProtegida>;
}

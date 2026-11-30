import { Rol } from '@mercado/shared';
import type { ReactNode } from 'react';
import { RutaProtegida } from '@/components/acceso';

/** Entregas del repartidor: solo REPARTIDOR; otro rol ve la pantalla 403 (la API también lo exige). */
export default function LayoutRepartidor({ children }: { children: ReactNode }) {
  return <RutaProtegida roles={[Rol.REPARTIDOR]}>{children}</RutaProtegida>;
}

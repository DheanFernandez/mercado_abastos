import { Rol } from '@mercado/shared';
import type { ReactNode } from 'react';
import { RutaProtegida } from '@/components/acceso';

/** Mis pedidos: solo CLIENTE; sin sesión va a /ingresar y otro rol ve la pantalla 403 (la API también lo exige). */
export default function LayoutMisPedidos({ children }: { children: ReactNode }) {
  return <RutaProtegida roles={[Rol.CLIENTE]}>{children}</RutaProtegida>;
}

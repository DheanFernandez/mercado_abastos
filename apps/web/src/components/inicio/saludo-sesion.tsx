'use client';

import Link from 'next/link';
import { inicioDe } from '@/components/acceso';
import { useAuth } from '@/lib/auth/use-auth';

/** "Hola, <nombre>. Continuar": solo con sesión; lleva a la pantalla de inicio del rol. */
export function SaludoSesion() {
  const { sesion } = useAuth();
  if (sesion.estado !== 'autenticado') return null;
  return (
    <p className="text-sm">
      Hola, {sesion.usuario.name}.{' '}
      <Link href={inicioDe(sesion.usuario.role)} className="font-bold underline">
        Continuar
      </Link>
    </p>
  );
}

'use client';

import { EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { inicioDe } from '@/components/acceso';
import { useAuth } from '@/lib/auth/use-auth';

export default function Inicio() {
  const { sesion } = useAuth();
  return (
    <Pantalla
      titulo="Mercado de Abastos"
      descripcion="Compra en varios puestos con un solo carrito."
    >
      {sesion.estado === 'autenticado' ? (
        <>
          <p>Hola, {sesion.usuario.name}.</p>
          <EnlaceBoton href={inicioDe(sesion.usuario.role)} variante="primario">
            Continuar
          </EnlaceBoton>
        </>
      ) : (
        sesion.estado === 'anonimo' && (
          <div className="flex flex-col gap-3">
            <EnlaceBoton href="/ingresar" variante="primario">
              Ingresar
            </EnlaceBoton>
            <EnlaceBoton href="/registro">Crear cuenta de cliente</EnlaceBoton>
          </div>
        )
      )}
    </Pantalla>
  );
}

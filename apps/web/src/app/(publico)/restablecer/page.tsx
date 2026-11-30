'use client';

import { restablecerSchema } from '@mercado/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Campo } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, CargandoPagina, Pantalla } from '@/components/ui/ui';
import { api } from '@/lib/auth/api-client';
import { useTokenFragmento } from '@/lib/auth/use-token-fragmento';

export default function PaginaRestablecer() {
  const token = useTokenFragmento();
  const [listo, setListo] = useState(false);
  const f = useFormulario(
    restablecerSchema,
    { password: '' },
    async (datos) => {
      await api('/auth/password/reset', { metodo: 'POST', cuerpo: datos, autenticada: false });
      setListo(true);
    },
    (v) => ({ token, password: v.password }),
  );

  if (token === undefined) return <CargandoPagina />;

  return (
    <Pantalla titulo="Nueva contraseña" descripcion="Elige una contraseña nueva para tu cuenta.">
      {listo ? (
        <>
          <Alerta tipo="ok">
            Listo, cambiaste tu contraseña. Se cerraron tus sesiones abiertas; ingresa de nuevo.
          </Alerta>
          <Link href="/ingresar" className="underline">
            Ir a ingresar
          </Link>
        </>
      ) : token === null ? (
        <>
          <Alerta>El enlace no es válido o está incompleto. Pide uno nuevo.</Alerta>
          <Link href="/recuperar" className="underline">
            Pedir un enlace nuevo
          </Link>
        </>
      ) : (
        <form onSubmit={f.enviar} noValidate className="flex flex-col gap-4">
          {(f.errores.token ?? f.error) && <Alerta>{f.errores.token ?? f.error}</Alerta>}
          <Campo
            etiqueta="Contraseña nueva"
            type="password"
            autoComplete="new-password"
            value={f.valores.password}
            onChange={f.cambiar('password')}
            error={f.errores.password}
            ayuda="Mínimo 8 caracteres."
          />
          <Boton type="submit" cargando={f.enviando}>
            Cambiar contraseña
          </Boton>
          <Link href="/recuperar" className="text-sm underline">
            Pedir un enlace nuevo
          </Link>
        </form>
      )}
    </Pantalla>
  );
}

'use client';

import { olvideSchema } from '@mercado/shared';
import Link from 'next/link';
import { useState } from 'react';
import { SoloVisitantes } from '@/components/acceso';
import { Campo } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, Pantalla } from '@/components/ui/ui';
import { api } from '@/lib/auth/api-client';

function FormularioRecuperar() {
  const [enviado, setEnviado] = useState(false);
  const f = useFormulario(olvideSchema, { email: '' }, async (datos) => {
    await api('/auth/password/forgot', { metodo: 'POST', cuerpo: datos, autenticada: false });
    setEnviado(true);
  });

  return (
    <Pantalla
      titulo="Olvidé mi contraseña"
      descripcion="Te enviaremos un enlace para crear una contraseña nueva."
    >
      {enviado ? (
        // Mismo mensaje exista o no el email (anti-enumeración, FR-017).
        <Alerta tipo="ok">
          Si el email está registrado, recibirás un enlace en unos minutos. Revisa también la
          carpeta de spam. El enlace dura 30 minutos.
        </Alerta>
      ) : (
        <form onSubmit={f.enviar} noValidate className="flex flex-col gap-4">
          {f.error && <Alerta>{f.error}</Alerta>}
          <Campo
            etiqueta="Email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={f.valores.email}
            onChange={f.cambiar('email')}
            error={f.errores.email}
          />
          <Boton type="submit" cargando={f.enviando}>
            Enviar enlace
          </Boton>
        </form>
      )}
      <Link href="/ingresar" className="text-sm underline">
        Volver a ingresar
      </Link>
    </Pantalla>
  );
}

export default function PaginaRecuperar() {
  return (
    <SoloVisitantes>
      <FormularioRecuperar />
    </SoloVisitantes>
  );
}

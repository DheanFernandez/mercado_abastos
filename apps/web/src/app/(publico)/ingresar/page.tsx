'use client';

import { loginSchema } from '@mercado/shared';
import Link from 'next/link';
import { SoloVisitantes } from '@/components/acceso';
import { Campo } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, Pantalla } from '@/components/ui/ui';
import { useAuth } from '@/lib/auth/use-auth';

function FormularioIngreso() {
  const { ingresar } = useAuth();
  const f = useFormulario(loginSchema, { email: '', password: '' }, ingresar);

  return (
    <Pantalla titulo="Ingresar" descripcion="Entra con tu email y tu contraseña.">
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
        <Campo
          etiqueta="Contraseña"
          type="password"
          autoComplete="current-password"
          value={f.valores.password}
          onChange={f.cambiar('password')}
          error={f.errores.password}
        />
        <Boton type="submit" cargando={f.enviando} textoCargando="Ingresando…">
          Ingresar
        </Boton>
      </form>
      <p className="flex flex-col gap-2 text-sm">
        <Link href="/recuperar" className="underline">
          Olvidé mi contraseña
        </Link>
        <Link href="/registro" className="underline">
          Crear una cuenta de cliente
        </Link>
      </p>
    </Pantalla>
  );
}

export default function PaginaIngresar() {
  return (
    <SoloVisitantes>
      <FormularioIngreso />
    </SoloVisitantes>
  );
}

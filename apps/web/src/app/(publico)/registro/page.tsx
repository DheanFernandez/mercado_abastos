'use client';

import { registroSchema } from '@mercado/shared';
import Link from 'next/link';
import { SoloVisitantes } from '@/components/acceso';
import { Campo } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, Pantalla } from '@/components/ui/ui';
import { useAuth } from '@/lib/auth/use-auth';

function FormularioRegistro() {
  const { registrar } = useAuth();
  const f = useFormulario(
    registroSchema,
    { name: '', email: '', phone: '', password: '' },
    registrar,
  );

  return (
    <Pantalla
      titulo="Crear cuenta"
      descripcion="Regístrate como cliente para comprar en el mercado."
    >
      <form onSubmit={f.enviar} noValidate className="flex flex-col gap-4">
        {f.error && <Alerta>{f.error}</Alerta>}
        <Campo
          etiqueta="Nombre completo"
          autoComplete="name"
          value={f.valores.name}
          onChange={f.cambiar('name')}
          error={f.errores.name}
        />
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
          etiqueta="Celular"
          type="tel"
          autoComplete="tel-national"
          inputMode="numeric"
          value={f.valores.phone}
          onChange={f.cambiar('phone')}
          error={f.errores.phone}
          ayuda="9 dígitos, empieza por 9."
        />
        <Campo
          etiqueta="Contraseña"
          type="password"
          autoComplete="new-password"
          value={f.valores.password}
          onChange={f.cambiar('password')}
          error={f.errores.password}
          ayuda="Mínimo 8 caracteres."
        />
        <Boton type="submit" cargando={f.enviando} textoCargando="Creando cuenta…">
          Crear cuenta
        </Boton>
      </form>
      <p className="text-sm">
        ¿Ya tienes cuenta?{' '}
        <Link href="/ingresar" className="underline">
          Ingresar
        </Link>
      </p>
    </Pantalla>
  );
}

export default function PaginaRegistro() {
  return (
    <SoloVisitantes>
      <FormularioRegistro />
    </SoloVisitantes>
  );
}

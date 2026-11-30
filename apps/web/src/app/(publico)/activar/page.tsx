'use client';

import { activarSchema } from '@mercado/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Campo } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, CargandoPagina, Pantalla } from '@/components/ui/ui';
import { useAuth } from '@/lib/auth/use-auth';
import { useTokenFragmento } from '@/lib/auth/use-token-fragmento';

export default function PaginaActivar() {
  const token = useTokenFragmento();
  const router = useRouter();
  const { activar } = useAuth();
  const f = useFormulario(
    activarSchema,
    { password: '' },
    async (datos) => {
      await activar(datos);
      router.replace('/perfil');
    },
    (v) => ({ token, password: v.password }),
  );

  if (token === undefined) return <CargandoPagina />;

  return (
    <Pantalla
      titulo="Activar mi cuenta"
      descripcion="Elige tu contraseña para empezar a usar tu cuenta."
    >
      {token === null ? (
        <Alerta>
          El enlace no es válido o está incompleto. Pide al administrador que te reenvíe la
          invitación.
        </Alerta>
      ) : (
        <form onSubmit={f.enviar} noValidate className="flex flex-col gap-4">
          {(f.errores.token ?? f.error) && <Alerta>{f.errores.token ?? f.error}</Alerta>}
          <Campo
            etiqueta="Contraseña"
            type="password"
            autoComplete="new-password"
            value={f.valores.password}
            onChange={f.cambiar('password')}
            error={f.errores.password}
            ayuda="Mínimo 8 caracteres."
          />
          <Boton type="submit" cargando={f.enviando} textoCargando="Activando…">
            Activar cuenta
          </Boton>
        </form>
      )}
      <Link href="/ingresar" className="text-sm underline">
        Ya tengo cuenta: ingresar
      </Link>
    </Pantalla>
  );
}

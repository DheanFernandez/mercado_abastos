'use client';

import { ROLES_GESTIONABLES, altaUsuarioSchema, type Usuario } from '@mercado/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Campo, Selector } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, Pantalla } from '@/components/ui/ui';
import { api } from '@/lib/auth/api-client';
import { ROTULO_ROL } from '@/lib/formato';

export default function PaginaNuevoUsuario() {
  const router = useRouter();
  const f = useFormulario(
    altaUsuarioSchema,
    { name: '', email: '', phone: '', role: 'COMERCIANTE' },
    async (datos) => {
      const creado = await api<Usuario>('/users', { metodo: 'POST', cuerpo: datos });
      router.push(`/admin/usuarios/${creado.id}`);
    },
  );

  return (
    <Pantalla
      titulo="Nuevo usuario"
      descripcion="Recibirá un correo con un enlace de 72 horas para elegir su contraseña."
    >
      <form onSubmit={f.enviar} noValidate className="flex flex-col gap-4">
        {f.error && <Alerta>{f.error}</Alerta>}
        <Campo
          etiqueta="Nombre completo"
          value={f.valores.name}
          onChange={f.cambiar('name')}
          error={f.errores.name}
        />
        <Campo
          etiqueta="Email"
          type="email"
          inputMode="email"
          value={f.valores.email}
          onChange={f.cambiar('email')}
          error={f.errores.email}
        />
        <Campo
          etiqueta="Celular"
          type="tel"
          inputMode="numeric"
          value={f.valores.phone}
          onChange={f.cambiar('phone')}
          error={f.errores.phone}
        />
        <Selector
          etiqueta="Rol"
          value={f.valores.role}
          onChange={f.cambiar('role')}
          error={f.errores.role}
          opciones={ROLES_GESTIONABLES.map((r) => ({ valor: r, texto: ROTULO_ROL[r] }))}
        />
        <Boton type="submit" cargando={f.enviando} textoCargando="Creando…">
          Crear usuario
        </Boton>
      </form>
      <Link href="/admin/usuarios" className="text-sm underline">
        Volver a la lista
      </Link>
    </Pantalla>
  );
}

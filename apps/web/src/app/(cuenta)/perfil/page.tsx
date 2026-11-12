'use client';

import { cambioContrasenaSchema, perfilSchema, type Usuario } from '@mercado/shared';
import { useState } from 'react';
import { Campo } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, Pantalla, Tarjeta } from '@/components/ui/ui';
import { api } from '@/lib/auth/api-client';
import { useAuth } from '@/lib/auth/use-auth';
import { ROTULO_ROL } from '@/lib/formato';

function DatosPersonales({ usuario }: { usuario: Usuario }) {
  const { actualizarUsuario } = useAuth();
  const [guardado, setGuardado] = useState(false);
  const f = useFormulario(
    perfilSchema,
    { name: usuario.name, phone: usuario.phone },
    async (datos) => {
      const nuevo = await api<Usuario>('/me', { metodo: 'PATCH', cuerpo: datos });
      actualizarUsuario(nuevo);
      setGuardado(true);
    },
    // Solo se envía lo que cambió; el email no se edita desde el perfil.
    (v) => ({
      ...(v.name.trim() !== usuario.name ? { name: v.name } : {}),
      ...(v.phone.replace(/\s+/g, '') !== usuario.phone ? { phone: v.phone } : {}),
    }),
  );

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Mis datos</h2>
      <form
        onSubmit={(e) => {
          setGuardado(false);
          f.enviar(e);
        }}
        noValidate
        className="flex flex-col gap-4"
      >
        {f.error && <Alerta>{f.error}</Alerta>}
        {guardado && <Alerta tipo="ok">Datos guardados.</Alerta>}
        <Campo
          etiqueta="Email"
          value={usuario.email}
          readOnly
          disabled
          ayuda="El email no se puede cambiar."
        />
        <Campo
          etiqueta="Nombre completo"
          autoComplete="name"
          value={f.valores.name}
          onChange={f.cambiar('name')}
          error={f.errores.name}
        />
        <Campo
          etiqueta="Celular"
          type="tel"
          autoComplete="tel-national"
          inputMode="numeric"
          value={f.valores.phone}
          onChange={f.cambiar('phone')}
          error={f.errores.phone}
        />
        <Boton type="submit" cargando={f.enviando} textoCargando="Guardando…">
          Guardar cambios
        </Boton>
      </form>
    </Tarjeta>
  );
}

function CambioContrasena() {
  const [cambiada, setCambiada] = useState(false);
  const f = useFormulario(
    cambioContrasenaSchema,
    { currentPassword: '', newPassword: '' },
    async (datos, { limpiar }) => {
      await api('/me/password', { metodo: 'POST', cuerpo: datos });
      limpiar();
      setCambiada(true);
    },
  );

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Cambiar contraseña</h2>
      <form
        onSubmit={(e) => {
          setCambiada(false);
          f.enviar(e);
        }}
        noValidate
        className="flex flex-col gap-4"
      >
        {f.error && <Alerta>{f.error}</Alerta>}
        {cambiada && (
          <Alerta tipo="ok">
            Contraseña cambiada. Cerramos tus sesiones en otros dispositivos.
          </Alerta>
        )}
        <Campo
          etiqueta="Contraseña actual"
          type="password"
          autoComplete="current-password"
          value={f.valores.currentPassword}
          onChange={f.cambiar('currentPassword')}
          error={f.errores.currentPassword}
        />
        <Campo
          etiqueta="Contraseña nueva"
          type="password"
          autoComplete="new-password"
          value={f.valores.newPassword}
          onChange={f.cambiar('newPassword')}
          error={f.errores.newPassword}
          ayuda="Mínimo 8 caracteres."
        />
        <Boton type="submit" cargando={f.enviando} textoCargando="Cambiando…">
          Cambiar contraseña
        </Boton>
      </form>
    </Tarjeta>
  );
}

export default function PaginaPerfil() {
  const { sesion, salir } = useAuth();
  if (sesion.estado !== 'autenticado') return null;
  const { usuario } = sesion;

  return (
    <Pantalla titulo="Mi perfil" descripcion={`Rol: ${ROTULO_ROL[usuario.role]}`}>
      <DatosPersonales usuario={usuario} />
      <CambioContrasena />
      <Boton variante="secundario" onClick={() => void salir()}>
        Cerrar sesión
      </Boton>
    </Pantalla>
  );
}

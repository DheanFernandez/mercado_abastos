'use client';

import {
  EstadoCuenta,
  ROLES_GESTIONABLES,
  Rol,
  cambioRolSchema,
  correccionUsuarioSchema,
  motivoSchema,
  type UsuarioDetalle,
} from '@mercado/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Campo, Selector } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, CargandoPagina, Pantalla, Tarjeta } from '@/components/ui/ui';
import { api } from '@/lib/auth/api-client';
import { mensajeDeError } from '@/lib/errores';
import { ROTULO_ESTADO, ROTULO_ROL, fechaLima } from '@/lib/formato';
import { useCarga } from '@/lib/use-carga';

type Props = { usuario: UsuarioDetalle; alCambiar: () => void };

function Correccion({ usuario, alCambiar }: Props) {
  const [ok, setOk] = useState(false);
  const pendiente = usuario.status === EstadoCuenta.PENDIENTE_ACTIVACION;
  const f = useFormulario(
    correccionUsuarioSchema,
    { name: usuario.name, phone: usuario.phone, email: usuario.email },
    async (datos) => {
      await api(`/users/${usuario.id}`, { metodo: 'PATCH', cuerpo: datos });
      setOk(true);
      alCambiar();
    },
    // Solo lo que cambió; el email solo se puede corregir mientras la cuenta está pendiente.
    (v) => ({
      ...(v.name.trim() !== usuario.name ? { name: v.name } : {}),
      ...(v.phone.replace(/\s+/g, '') !== usuario.phone ? { phone: v.phone } : {}),
      ...(pendiente && v.email.trim().toLowerCase() !== usuario.email ? { email: v.email } : {}),
    }),
  );

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Corregir datos</h2>
      <form
        onSubmit={(e) => {
          setOk(false);
          f.enviar(e);
        }}
        noValidate
        className="flex flex-col gap-4"
      >
        {f.error && <Alerta>{f.error}</Alerta>}
        {ok && <Alerta tipo="ok">Datos corregidos.</Alerta>}
        <Campo
          etiqueta="Nombre"
          value={f.valores.name}
          onChange={f.cambiar('name')}
          error={f.errores.name}
        />
        <Campo
          etiqueta="Celular"
          type="tel"
          inputMode="numeric"
          value={f.valores.phone}
          onChange={f.cambiar('phone')}
          error={f.errores.phone}
        />
        <Campo
          etiqueta="Email"
          type="email"
          inputMode="email"
          value={f.valores.email}
          onChange={f.cambiar('email')}
          error={f.errores.email}
          disabled={!pendiente}
          ayuda={
            pendiente
              ? 'Al cambiarlo se envía un enlace nuevo a este email.'
              : 'Solo se corrige mientras la cuenta está pendiente.'
          }
        />
        <Boton type="submit" cargando={f.enviando} textoCargando="Guardando…">
          Guardar
        </Boton>
      </form>
    </Tarjeta>
  );
}

function Reenvio({ usuario }: { usuario: UsuarioDetalle }) {
  const [estado, setEstado] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  const reenviar = async () => {
    setEnviando(true);
    setEstado(null);
    try {
      await api(`/users/${usuario.id}/activation-link`, { metodo: 'POST' });
      setEstado({ tipo: 'ok', texto: 'Enlace reenviado. El anterior dejó de valer.' });
    } catch (e) {
      setEstado({ tipo: 'error', texto: mensajeDeError(e) });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Activación pendiente</h2>
      <p className="text-sm">Esta persona aún no eligió su contraseña.</p>
      {estado && <Alerta tipo={estado.tipo}>{estado.texto}</Alerta>}
      <Boton variante="secundario" cargando={enviando} onClick={() => void reenviar()}>
        Reenviar enlace de activación
      </Boton>
    </Tarjeta>
  );
}

function CambioRol({ usuario, alCambiar }: Props) {
  const [ok, setOk] = useState(false);
  const f = useFormulario(cambioRolSchema, { role: usuario.role }, async (datos) => {
    await api(`/users/${usuario.id}/role`, { metodo: 'PUT', cuerpo: datos });
    setOk(true);
    alCambiar();
  });

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Cambiar rol</h2>
      <form
        onSubmit={(e) => {
          setOk(false);
          f.enviar(e);
        }}
        noValidate
        className="flex flex-col gap-4"
      >
        {f.error && <Alerta>{f.error}</Alerta>}
        {ok && <Alerta tipo="ok">Rol cambiado. Se cerraron sus sesiones.</Alerta>}
        <Selector
          etiqueta="Rol"
          value={f.valores.role}
          onChange={f.cambiar('role')}
          error={f.errores.role}
          opciones={ROLES_GESTIONABLES.map((r) => ({ valor: r, texto: ROTULO_ROL[r] }))}
        />
        <Boton type="submit" cargando={f.enviando} textoCargando="Cambiando…">
          Cambiar rol
        </Boton>
      </form>
    </Tarjeta>
  );
}

function Suspension({ usuario, alCambiar }: Props) {
  const suspendida = usuario.status === EstadoCuenta.SUSPENDIDA;
  const accion = suspendida ? 'reactivation' : 'suspension';
  const f = useFormulario(motivoSchema, { reason: '' }, async (datos, { limpiar }) => {
    await api(`/users/${usuario.id}/${accion}`, { metodo: 'POST', cuerpo: datos });
    limpiar();
    alCambiar();
  });

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">
        {suspendida ? 'Reactivar cuenta' : 'Suspender cuenta'}
      </h2>
      <form onSubmit={f.enviar} noValidate className="flex flex-col gap-4">
        {f.error && <Alerta>{f.error}</Alerta>}
        <Campo
          etiqueta="Motivo"
          value={f.valores.reason}
          onChange={f.cambiar('reason')}
          error={f.errores.reason}
          ayuda="Entre 5 y 500 caracteres; queda en el historial."
        />
        <Boton
          type="submit"
          variante={suspendida ? 'primario' : 'peligro'}
          cargando={f.enviando}
          textoCargando="Guardando…"
        >
          {suspendida ? 'Reactivar' : 'Suspender'}
        </Boton>
      </form>
    </Tarjeta>
  );
}

function Detalle() {
  const { id } = useParams<{ id: string }>();
  const { datos, error, cargando, recargar } = useCarga(
    () => api<UsuarioDetalle>(`/users/${id}`),
    id,
  );

  if (cargando) return <CargandoPagina />;
  if (error || !datos) {
    return (
      <Pantalla titulo="Usuario">
        <Alerta>{error ?? 'No encontramos a este usuario.'}</Alerta>
        <Link href="/admin/usuarios" className="underline">
          Volver a la lista
        </Link>
      </Pantalla>
    );
  }

  const cambiable = datos.role !== Rol.CLIENTE;
  return (
    <Pantalla
      titulo={datos.name}
      descripcion={`${ROTULO_ROL[datos.role]} · ${ROTULO_ESTADO[datos.status]}`}
    >
      <Link href="/admin/usuarios" className="text-sm underline">
        Volver a la lista
      </Link>
      <p className="break-all text-sm">{datos.email}</p>
      <Correccion
        key={`${datos.name}|${datos.phone}|${datos.email}`}
        usuario={datos}
        alCambiar={recargar}
      />
      {datos.status === EstadoCuenta.PENDIENTE_ACTIVACION && <Reenvio usuario={datos} />}
      {cambiable && <CambioRol key={datos.role} usuario={datos} alCambiar={recargar} />}
      <Suspension key={datos.status} usuario={datos} alCambiar={recargar} />
      <Tarjeta>
        <h2 className="text-lg font-semibold">Historial de suspensiones</h2>
        {datos.historialEstado.length === 0 ? (
          <p className="text-sm">Sin movimientos.</p>
        ) : (
          <ul className="flex flex-col gap-3 text-sm">
            {datos.historialEstado.map((h) => (
              <li key={`${h.fecha}-${h.accion}`}>
                <strong>{h.accion === 'SUSPENDER' ? 'Suspendida' : 'Reactivada'}</strong> ·{' '}
                {fechaLima(h.fecha)} (hora de Lima)
                <br />
                {h.motivo}
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </Pantalla>
  );
}

export default function PaginaUsuario() {
  return (
    <Suspense fallback={<CargandoPagina />}>
      <Detalle />
    </Suspense>
  );
}

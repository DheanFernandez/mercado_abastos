'use client';

import { ESTADOS_CUENTA, ROLES, type PaginaUsuarios } from '@mercado/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Campo, Selector } from '@/components/form/campo';
import { Alerta, Boton, Cargando, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { api } from '@/lib/auth/api-client';
import { ROTULO_ESTADO, ROTULO_ROL } from '@/lib/formato';
import { useCarga } from '@/lib/use-carga';

const TAMANO = 20;

interface Filtros {
  q: string;
  role: string;
  status: string;
  page: number;
}

export default function PaginaUsuarios() {
  // `borrador` es lo que se escribe; `filtros` lo que se consulta (al enviar el formulario).
  const [borrador, setBorrador] = useState({ q: '', role: '', status: '' });
  const [filtros, setFiltros] = useState<Filtros>({ q: '', role: '', status: '', page: 1 });

  const consulta = new URLSearchParams({ page: String(filtros.page), pageSize: String(TAMANO) });
  if (filtros.q) consulta.set('q', filtros.q);
  if (filtros.role) consulta.set('role', filtros.role);
  if (filtros.status) consulta.set('status', filtros.status);
  const clave = consulta.toString();

  const { datos, error, cargando } = useCarga(() => api<PaginaUsuarios>(`/users?${clave}`), clave);
  const paginas = datos ? Math.max(1, Math.ceil(datos.total / datos.pageSize)) : 1;

  return (
    <Pantalla titulo="Usuarios" ancho="max-w-3xl">
      <EnlaceBoton href="/admin/usuarios/nuevo" variante="primario">
        Nuevo usuario
      </EnlaceBoton>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setFiltros({ ...borrador, q: borrador.q.trim(), page: 1 });
        }}
        className="grid grid-cols-1 gap-3 sm:grid-cols-3"
      >
        <Campo
          etiqueta="Buscar por nombre o email"
          type="search"
          value={borrador.q}
          onChange={(e) => setBorrador({ ...borrador, q: e.target.value })}
        />
        <Selector
          etiqueta="Rol"
          value={borrador.role}
          onChange={(e) => setBorrador({ ...borrador, role: e.target.value })}
          opciones={[
            { valor: '', texto: 'Todos' },
            ...ROLES.map((r) => ({ valor: r, texto: ROTULO_ROL[r] })),
          ]}
        />
        <Selector
          etiqueta="Estado"
          value={borrador.status}
          onChange={(e) => setBorrador({ ...borrador, status: e.target.value })}
          opciones={[
            { valor: '', texto: 'Todos' },
            ...ESTADOS_CUENTA.map((s) => ({ valor: s, texto: ROTULO_ESTADO[s] })),
          ]}
        />
        <Boton type="submit" className="sm:col-span-3">
          Buscar
        </Boton>
      </form>

      {error && <Alerta>{error}</Alerta>}
      {cargando && <Cargando />}
      {datos && datos.items.length === 0 && (
        <Alerta tipo="info">No hay usuarios con esos filtros.</Alerta>
      )}
      {datos && datos.items.length > 0 && (
        <>
          <ul className="flex flex-col gap-3">
            {datos.items.map((u) => (
              <li key={u.id}>
                <Link
                  href={`/admin/usuarios/${u.id}`}
                  className="flex flex-col gap-1 rounded-xl border border-black/10 p-3 dark:border-white/15"
                >
                  <span className="font-medium">{u.name}</span>
                  <span className="break-all text-sm text-zinc-600 dark:text-zinc-400">
                    {u.email}
                  </span>
                  <span className="text-sm">
                    {ROTULO_ROL[u.role]} · {ROTULO_ESTADO[u.status]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <nav aria-label="Páginas" className="flex items-center justify-between gap-3">
            <Boton
              variante="secundario"
              disabled={filtros.page <= 1}
              onClick={() => setFiltros({ ...filtros, page: filtros.page - 1 })}
            >
              Anterior
            </Boton>
            <span className="text-sm">
              Página {datos.page} de {paginas}
            </span>
            <Boton
              variante="secundario"
              disabled={filtros.page >= paginas}
              onClick={() => setFiltros({ ...filtros, page: filtros.page + 1 })}
            >
              Siguiente
            </Boton>
          </nav>
        </>
      )}
    </Pantalla>
  );
}

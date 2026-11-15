'use client';

import { categoriaSchema, edicionCategoriaSchema, type Categoria } from '@mercado/shared';
import { useState } from 'react';
import { Campo } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, Cargando, Pantalla, Tarjeta } from '@/components/ui/ui';
import { crearCategoria, editarCategoria, listarCategorias } from '@/lib/catalogo/api';
import { mensajeDeError } from '@/lib/errores';
import { useCarga } from '@/lib/use-carga';

function NuevaCategoria({ alCrear }: { alCrear: () => void }) {
  const [ok, setOk] = useState(false);
  const f = useFormulario(categoriaSchema, { name: '' }, async (datos, { limpiar }) => {
    await crearCategoria(datos);
    limpiar();
    setOk(true);
    alCrear();
  });

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Nueva categoría</h2>
      <form
        onSubmit={(e) => {
          setOk(false);
          f.enviar(e);
        }}
        noValidate
        className="flex flex-col gap-4"
      >
        {f.error && <Alerta>{f.error}</Alerta>}
        {ok && <Alerta tipo="ok">Categoría creada.</Alerta>}
        <Campo
          etiqueta="Nombre de la categoría"
          value={f.valores.name}
          onChange={f.cambiar('name')}
          error={f.errores.name}
          ayuda="Entre 2 y 50 caracteres, p. ej. Frutas."
        />
        <Boton type="submit" cargando={f.enviando} textoCargando="Creando…">
          Crear categoría
        </Boton>
      </form>
    </Tarjeta>
  );
}

function Renombrar({
  categoria,
  alTerminar,
}: {
  categoria: Categoria;
  alTerminar: (cambiada: boolean) => void;
}) {
  const f = useFormulario(
    edicionCategoriaSchema,
    { name: categoria.name },
    async (datos) => {
      await editarCategoria(categoria.id, datos);
      alTerminar(true);
    },
    // Solo si cambió (la API exige al menos un campo).
    (v) => (v.name.trim() !== categoria.name ? { name: v.name } : {}),
  );
  return (
    <form onSubmit={f.enviar} noValidate className="flex flex-col gap-3">
      {f.error && <Alerta>{f.error}</Alerta>}
      <Campo
        etiqueta={`Nombre de ${categoria.name}`}
        value={f.valores.name}
        onChange={f.cambiar('name')}
        error={f.errores.name}
      />
      <div className="grid grid-cols-2 gap-3">
        <Boton variante="secundario" onClick={() => alTerminar(false)}>
          Cancelar
        </Boton>
        <Boton type="submit" cargando={f.enviando} textoCargando="Guardando…">
          Guardar
        </Boton>
      </div>
    </form>
  );
}

function FilaCategoria({ categoria, alCambiar }: { categoria: Categoria; alCambiar: () => void }) {
  const [editando, setEditando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cambiarEstado = async () => {
    setEnviando(true);
    setError(null);
    try {
      await editarCategoria(categoria.id, { isActive: !categoria.isActive });
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-black/10 p-3 dark:border-white/15">
      {editando ? (
        <Renombrar
          categoria={categoria}
          alTerminar={(cambiada) => {
            setEditando(false);
            if (cambiada) alCambiar();
          }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium break-words">{categoria.name}</span>
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${
                categoria.isActive
                  ? 'border-green-600/40 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300'
                  : 'border-black/15 bg-zinc-50 text-zinc-700 dark:border-white/15 dark:bg-zinc-900 dark:text-zinc-300'
              }`}
            >
              {categoria.isActive ? 'Activa' : 'Inactiva'}
            </span>
          </div>
          {error && <Alerta>{error}</Alerta>}
          <div className="grid grid-cols-2 gap-3">
            <Boton variante="secundario" onClick={() => setEditando(true)}>
              Renombrar
            </Boton>
            <Boton
              variante="secundario"
              cargando={enviando}
              textoCargando="Guardando…"
              onClick={() => void cambiarEstado()}
            >
              {categoria.isActive ? 'Desactivar' : 'Activar'}
            </Boton>
          </div>
        </>
      )}
    </li>
  );
}

export default function PaginaCategorias() {
  const { datos, error, cargando, recargar } = useCarga(listarCategorias, 'categorias');

  return (
    <Pantalla
      titulo="Categorías"
      descripcion="Agrupan los productos de todos los puestos. Una categoría inactiva no admite productos nuevos."
    >
      <NuevaCategoria alCrear={recargar} />
      {error && <Alerta>{error}</Alerta>}
      {cargando && !datos && <Cargando />}
      {datos && datos.length === 0 && <Alerta tipo="info">Aún no hay categorías.</Alerta>}
      {datos && datos.length > 0 && (
        <ul className="flex flex-col gap-3">
          {datos.map((c) => (
            <FilaCategoria
              key={`${c.id}|${c.name}|${c.isActive}`}
              categoria={c}
              alCambiar={recargar}
            />
          ))}
        </ul>
      )}
    </Pantalla>
  );
}

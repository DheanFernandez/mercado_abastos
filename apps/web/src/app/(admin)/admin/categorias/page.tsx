'use client';

import { categoriaSchema, edicionCategoriaSchema, type Categoria } from '@mercado/shared';
import { useState, type FormEvent } from 'react';
import { Campo } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { ImagenConFallback } from '@/components/ui/imagen-con-fallback';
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

/** Edición de una categoría: nombre, orden e imagen (ruta `/images/categorias/…` o URL https) con vista previa. */
function EditarCategoria({
  categoria,
  alTerminar,
}: {
  categoria: Categoria;
  alTerminar: (cambiada: boolean) => void;
}) {
  const [nombre, setNombre] = useState(categoria.name);
  const [orden, setOrden] = useState(String(categoria.order));
  const [imagen, setImagen] = useState(categoria.imageUrl ?? '');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    // Solo viaja lo que cambió (la API exige al menos un campo).
    const cambios: Record<string, unknown> = {};
    if (nombre.trim() !== categoria.name) cambios.name = nombre;
    if (orden.trim() !== String(categoria.order)) cambios.order = Number(orden);
    if (imagen.trim() !== (categoria.imageUrl ?? '')) cambios.imageUrl = imagen.trim() || null;
    if (Object.keys(cambios).length === 0) return alTerminar(false);
    const valido = edicionCategoriaSchema.safeParse(cambios);
    if (!valido.success) {
      setErrores(
        Object.fromEntries(
          valido.error.issues.map((i) => [String(i.path[0] ?? 'name'), i.message]),
        ),
      );
      return;
    }
    setErrores({});
    setEnviando(true);
    setError(null);
    try {
      await editarCategoria(categoria.id, valido.data);
      alTerminar(true);
    } catch (fallo) {
      setError(mensajeDeError(fallo));
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={(e) => void guardar(e)} noValidate className="flex flex-col gap-3">
      {error && <Alerta>{error}</Alerta>}
      <Campo
        etiqueta={`Nombre de ${categoria.name}`}
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        error={errores.name}
      />
      <Campo
        etiqueta={`Orden de ${categoria.name}`}
        type="number"
        inputMode="numeric"
        min={0}
        max={9999}
        value={orden}
        onChange={(e) => setOrden(e.target.value)}
        error={errores.order}
        ayuda="Las categorías con número menor salen primero."
      />
      <Campo
        etiqueta={`Imagen de ${categoria.name}`}
        value={imagen}
        onChange={(e) => setImagen(e.target.value)}
        error={errores.imageUrl}
        placeholder="/images/categorias/frutas.jpg"
        ayuda="Ruta /images/categorias/… o URL https. Déjala vacía para quitar la imagen."
      />
      <div className="flex items-center gap-3">
        <ImagenConFallback
          src={imagen.trim() || null}
          alt={`Vista previa de ${categoria.name}`}
          inicial={nombre}
          className="size-16 shrink-0 rounded-full"
        />
        <span className="text-sm text-secundario">
          Vista previa (si no carga, se muestra la inicial).
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Boton variante="secundario" disabled={enviando} onClick={() => alTerminar(false)}>
          Cancelar
        </Boton>
        <Boton type="submit" cargando={enviando} textoCargando="Guardando…">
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
    <li className="flex flex-col gap-3 rounded-tarjeta border border-borde bg-background shadow-sm p-3">
      {editando ? (
        <EditarCategoria
          categoria={categoria}
          alTerminar={(cambiada) => {
            setEditando(false);
            if (cambiada) alCambiar();
          }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <ImagenConFallback
              src={categoria.imageUrl}
              alt=""
              inicial={categoria.name}
              className="size-10 shrink-0 rounded-full"
            />
            <span className="font-semibold break-words">{categoria.name}</span>
            <span className="text-xs text-secundario" data-testid="categoria-orden">
              Orden {categoria.order}
            </span>
            <span
              className={`inline-flex items-center rounded-control border px-2 py-0.5 text-xs font-semibold ${
                categoria.isActive
                  ? 'border-exito-borde bg-exito-fondo text-exito'
                  : 'border-borde bg-superficie text-secundario'
              }`}
            >
              {categoria.isActive ? 'Activa' : 'Inactiva'}
            </span>
          </div>
          {error && <Alerta>{error}</Alerta>}
          <div className="grid grid-cols-2 gap-3">
            <Boton variante="secundario" onClick={() => setEditando(true)}>
              Editar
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

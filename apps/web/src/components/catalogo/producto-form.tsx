'use client';

import {
  ModoVenta,
  edicionProductoSchema,
  productoSchema,
  type Categoria,
  type EdicionProductoInput,
  type Producto,
  type ProductoInput,
} from '@mercado/shared';
import { useId, useState } from 'react';
import { Campo, Selector } from '@/components/form/campo';
import { useFormulario, type Formulario } from '@/components/form/use-formulario';
import { Alerta, Boton } from '@/components/ui/ui';
import { crearProducto, editarProducto } from '@/lib/catalogo/api';
import { centimosASoles, solesACentimos } from '@/lib/catalogo/precio';

const ERROR_PRECIO = 'Escribe el precio en soles con hasta 2 decimales, p. ej. 3.50.';

type Valores = {
  name: string;
  description: string;
  categoryId: string;
  saleMode: string;
  presentation: string;
  price: string;
  stock: string;
};

function opcionesCategoria(categorias: Categoria[], actual?: string) {
  const opciones = categorias.map((c) => ({ valor: c.id, texto: c.name }));
  // El producto puede tener una categoría desactivada después: se conserva sin dejar el campo vacío.
  if (actual && !categorias.some((c) => c.id === actual)) {
    opciones.unshift({ valor: actual, texto: 'Categoría actual (inactiva)' });
  }
  return [{ valor: '', texto: 'Elige una categoría' }, ...opciones];
}

function Campos({
  f,
  categorias,
  actual,
  errorPrecio,
  edicion,
  deshabilitado,
}: {
  f: Formulario<Valores>;
  categorias: Categoria[];
  actual?: string;
  errorPrecio: string | null;
  edicion: boolean;
  deshabilitado: boolean;
}) {
  const idDescripcion = useId();
  const porKilo = f.valores.saleMode === ModoVenta.POR_KILO;
  return (
    <>
      <Campo
        etiqueta="Nombre del producto"
        value={f.valores.name}
        onChange={f.cambiar('name')}
        error={f.errores.name}
        ayuda="Entre 2 y 80 caracteres."
        disabled={deshabilitado}
      />
      <Selector
        etiqueta="Categoría"
        value={f.valores.categoryId}
        onChange={f.cambiar('categoryId')}
        opciones={opcionesCategoria(categorias, actual)}
        error={f.errores.categoryId}
      />
      <Campo
        etiqueta="Presentación"
        value={f.valores.presentation}
        onChange={f.cambiar('presentation')}
        error={f.errores.presentation}
        ayuda="Cómo se vende: kg, docena, bolsa de 500 g…"
        disabled={deshabilitado}
      />
      <Campo
        etiqueta="Precio (S/)"
        inputMode="decimal"
        value={f.valores.price}
        onChange={f.cambiar('price')}
        error={f.errores.priceCents ?? errorPrecio ?? undefined}
        ayuda="En soles, p. ej. 3.50."
        disabled={deshabilitado}
      />
      {edicion ? (
        <p className="text-sm">
          Se vende <strong>{porKilo ? 'por kilo' : 'por unidad'}</strong>. El modo de venta no se
          cambia; para ajustar el stock usa la sección Stock.
        </p>
      ) : (
        <>
          <Selector
            etiqueta="Modo de venta"
            value={f.valores.saleMode}
            onChange={f.cambiar('saleMode')}
            opciones={[
              { valor: ModoVenta.POR_UNIDAD, texto: 'Por unidad' },
              { valor: ModoVenta.POR_KILO, texto: 'Por kilo' },
            ]}
            error={f.errores.saleMode}
          />
          <Campo
            etiqueta={porKilo ? 'Stock inicial (kg)' : 'Stock inicial (unidades)'}
            inputMode={porKilo ? 'decimal' : 'numeric'}
            value={f.valores.stock}
            onChange={f.cambiar('stock')}
            error={f.errores.stock}
            ayuda={porKilo ? 'Hasta 3 decimales, p. ej. 10.500.' : 'Número entero.'}
          />
        </>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={idDescripcion} className="text-sm font-medium">
          Descripción (opcional)
        </label>
        <textarea
          id={idDescripcion}
          rows={3}
          value={f.valores.description}
          disabled={deshabilitado}
          onChange={(e) => f.fijar('description', e.target.value)}
          aria-invalid={f.errores.description ? true : undefined}
          className={`w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base ${
            f.errores.description ? 'border-red-600' : 'border-black/20 dark:border-white/25'
          }`}
        />
        {f.errores.description ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {f.errores.description}
          </p>
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Hasta 500 caracteres.</p>
        )}
      </div>
    </>
  );
}

/** Descripción vacía: se omite al crear. */
const opcional = (texto: string) => (texto.trim() ? texto : undefined);

export function ProductoNuevoForm({
  puestoId,
  categorias,
  alCrear,
}: {
  puestoId: string;
  categorias: Categoria[];
  alCrear: (producto: Producto) => void;
}) {
  const [errorPrecio, setErrorPrecio] = useState<string | null>(null);
  const f = useFormulario<Valores, ProductoInput>(
    productoSchema,
    {
      name: '',
      description: '',
      categoryId: '',
      saleMode: ModoVenta.POR_UNIDAD,
      presentation: '',
      price: '',
      stock: '',
    },
    async (datos) => alCrear(await crearProducto(puestoId, datos)),
    (v) => ({
      name: v.name,
      description: opcional(v.description),
      categoryId: v.categoryId,
      saleMode: v.saleMode,
      presentation: v.presentation,
      priceCents: solesACentimos(v.price) ?? 0,
      stock: v.stock,
    }),
  );

  return (
    <form
      onSubmit={(e) => {
        if (solesACentimos(f.valores.price) === null) {
          e.preventDefault();
          setErrorPrecio(ERROR_PRECIO);
          return;
        }
        setErrorPrecio(null);
        f.enviar(e);
      }}
      noValidate
      className="flex flex-col gap-4"
    >
      {f.error && <Alerta>{f.error}</Alerta>}
      <Campos
        f={f}
        categorias={categorias}
        errorPrecio={errorPrecio}
        edicion={false}
        deshabilitado={false}
      />
      <Boton type="submit" cargando={f.enviando} textoCargando="Creando…">
        Crear producto
      </Boton>
    </form>
  );
}

export function ProductoEdicionForm({
  puestoId,
  producto,
  categorias,
  alGuardar,
  deshabilitado = false,
}: {
  puestoId: string;
  producto: Producto;
  categorias: Categoria[];
  alGuardar: () => void;
  deshabilitado?: boolean;
}) {
  const [errorPrecio, setErrorPrecio] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const f = useFormulario<Valores, EdicionProductoInput>(
    edicionProductoSchema,
    {
      name: producto.name,
      description: producto.description ?? '',
      categoryId: producto.categoryId,
      saleMode: producto.saleMode,
      presentation: producto.presentation,
      price: centimosASoles(producto.priceCents),
      stock: '',
    },
    async (datos) => {
      await editarProducto(puestoId, producto.id, datos);
      setOk(true);
      alGuardar();
    },
    // Solo lo que cambió (la API exige al menos un campo).
    (v) => {
      const centimos = solesACentimos(v.price) ?? 0;
      const descripcion = v.description.trim() || null;
      return {
        ...(v.name.trim() !== producto.name ? { name: v.name } : {}),
        ...(descripcion !== producto.description ? { description: descripcion } : {}),
        ...(v.categoryId !== producto.categoryId ? { categoryId: v.categoryId } : {}),
        ...(v.presentation.trim() !== producto.presentation
          ? { presentation: v.presentation }
          : {}),
        ...(centimos !== producto.priceCents ? { priceCents: centimos } : {}),
      };
    },
  );

  return (
    <form
      onSubmit={(e) => {
        setOk(false);
        if (solesACentimos(f.valores.price) === null) {
          e.preventDefault();
          setErrorPrecio(ERROR_PRECIO);
          return;
        }
        setErrorPrecio(null);
        f.enviar(e);
      }}
      noValidate
      className="flex flex-col gap-4"
    >
      {f.error && <Alerta>{f.error}</Alerta>}
      {ok && <Alerta tipo="ok">Producto guardado.</Alerta>}
      <Campos
        f={f}
        categorias={categorias}
        actual={producto.categoryId}
        errorPrecio={errorPrecio}
        edicion
        deshabilitado={deshabilitado}
      />
      <Boton
        type="submit"
        disabled={deshabilitado}
        cargando={f.enviando}
        textoCargando="Guardando…"
      >
        Guardar cambios
      </Boton>
    </form>
  );
}

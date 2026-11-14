'use client';

import { puestoSchema } from '@mercado/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Campo, Selector } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, Cargando, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { crearPuesto, listarSectores } from '@/lib/market/api';
import { useCarga } from '@/lib/use-carga';

/** Alta de puesto (FR-003): nace INACTIVO, sin comerciante y con su tienda cerrada. */
export default function PaginaNuevoPuesto() {
  const router = useRouter();
  const sectores = useCarga(listarSectores, 'sectores');
  const f = useFormulario(puestoSchema, { code: '', sectorId: '', number: '' }, async (datos) => {
    const creado = await crearPuesto(datos);
    router.push(`/admin/puestos/${creado.id}`);
  });

  return (
    <Pantalla
      titulo="Nuevo puesto"
      descripcion="Se crea inactivo y sin comerciante; su tienda queda cerrada."
    >
      {sectores.cargando && <Cargando />}
      {sectores.error && <Alerta>{sectores.error}</Alerta>}
      {sectores.datos && sectores.datos.length === 0 && (
        <>
          <Alerta tipo="info">Primero crea un sector para ubicar el puesto.</Alerta>
          <EnlaceBoton href="/admin/sectores" variante="primario">
            Ir a sectores
          </EnlaceBoton>
        </>
      )}
      {sectores.datos && sectores.datos.length > 0 && (
        <form onSubmit={f.enviar} noValidate className="flex flex-col gap-4">
          {f.error && <Alerta>{f.error}</Alerta>}
          <Campo
            etiqueta="Código"
            value={f.valores.code}
            onChange={f.cambiar('code')}
            error={f.errores.code}
            autoCapitalize="characters"
            ayuda="De 2 a 12 letras sin tilde, dígitos o guion. No se puede cambiar después."
          />
          <Selector
            etiqueta="Sector"
            value={f.valores.sectorId}
            onChange={f.cambiar('sectorId')}
            error={f.errores.sectorId}
            opciones={[
              { valor: '', texto: 'Elige un sector' },
              ...sectores.datos.map((s) => ({ valor: s.id, texto: s.name })),
            ]}
          />
          <Campo
            etiqueta="Número"
            value={f.valores.number}
            onChange={f.cambiar('number')}
            error={f.errores.number}
            autoCapitalize="characters"
            ayuda="Único dentro del sector, p. ej. 12 o 12A."
          />
          <Boton type="submit" cargando={f.enviando} textoCargando="Creando…">
            Crear puesto
          </Boton>
        </form>
      )}
      <Link href="/admin/puestos" className="text-sm underline">
        Volver al plano
      </Link>
    </Pantalla>
  );
}

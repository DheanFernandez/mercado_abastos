import { Pantalla } from '@/components/ui/ui';

export const metadata = { title: 'Créditos de fotos' };

/** Créditos de las fotografías del sitio. El detalle por archivo vive en `docs/creditos-imagenes.md`. */
export default function Creditos() {
  return (
    <Pantalla
      titulo="Créditos de fotos"
      descripcion="Las fotografías de Inicio y de las categorías se muestran con el permiso de sus autores."
      ancho="max-w-3xl"
    >
      <p className="text-secundario">
        Estamos reuniendo la autoría y la licencia de cada imagen. Si una foto es tuya y quieres que
        se acredite o se retire, escríbenos.
      </p>
    </Pantalla>
  );
}

'use client';

import { aCamposDeError } from '@mercado/shared';
import { useCallback, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { camposDeError, mensajeDeError } from '@/lib/errores';

type ErrorZod = Parameters<typeof aCamposDeError>[0];

/** Lo único que se usa de un esquema de zod: así la web no depende de zod directamente. */
interface Esquema<Salida> {
  safeParse(valor: unknown): { success: true; data: Salida } | { success: false; error: ErrorZod };
}

export interface Formulario<V extends Record<string, string>> {
  valores: V;
  /** Error por campo, de la validación local o de la API (FR-041). */
  errores: Record<string, string>;
  /** Error general (no ligado a un campo). */
  error: string | null;
  enviando: boolean;
  cambiar: (
    campo: keyof V & string,
  ) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
  fijar: (campo: keyof V & string, valor: string) => void;
  enviar: (e: FormEvent) => void;
  limpiar: () => void;
}

/**
 * Estado común de un formulario: valida en el cliente con el esquema compartido (los mismos mensajes que
 * la API), muestra el error junto a cada campo y evita el doble envío.
 */
export function useFormulario<V extends Record<string, string>, Salida>(
  esquema: Esquema<Salida>,
  inicial: V,
  alEnviar: (datos: Salida, form: { limpiar: () => void }) => Promise<void>,
  /** Convierte los valores del formulario antes de validar (p. ej. quitar campos vacíos). */
  preparar: (valores: V) => unknown = (v) => v,
): Formulario<V> {
  const [valores, setValores] = useState<V>(inicial);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enCurso = useRef(false);

  const fijar = useCallback((campo: string, valor: string) => {
    setValores((v) => ({ ...v, [campo]: valor }));
    setErrores((e) => {
      if (!(campo in e)) return e;
      const resto = { ...e };
      delete resto[campo];
      return resto;
    });
  }, []);

  const limpiar = () => {
    setValores(inicial);
    setErrores({});
    setError(null);
  };

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (enCurso.current) return;
    setError(null);

    const resultado = esquema.safeParse(preparar(valores));
    if (!resultado.success) {
      const campos = Object.fromEntries(
        aCamposDeError(resultado.error).map((c) => [c.campo, c.mensaje]),
      );
      setErrores(campos);
      setError(campos.cuerpo ?? null);
      return;
    }

    setErrores({});
    enCurso.current = true;
    setEnviando(true);
    alEnviar(resultado.data, { limpiar })
      .catch((fallo: unknown) => {
        setErrores(camposDeError(fallo));
        setError(mensajeDeError(fallo));
      })
      .finally(() => {
        enCurso.current = false;
        setEnviando(false);
      });
  };

  return {
    valores,
    errores,
    error,
    enviando,
    cambiar: (campo) => (e) => fijar(campo, e.target.value),
    fijar,
    enviar,
    limpiar,
  };
}

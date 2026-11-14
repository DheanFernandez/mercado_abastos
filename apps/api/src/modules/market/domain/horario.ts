import { DIAS_SEMANA, type DiaSemana, type Horario } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';

// Horario de atención de la tienda (FR-020, research R9). El esquema de @mercado/shared ya valida la
// entrada HTTP; esta comprobación lo garantiza también en el dominio antes de guardar.

const NOMBRE_DIA: Record<DiaSemana, string> = {
  LUNES: 'lunes',
  MARTES: 'martes',
  MIERCOLES: 'miércoles',
  JUEVES: 'jueves',
  VIERNES: 'viernes',
  SABADO: 'sábado',
  DOMINGO: 'domingo',
};

const invalido = (campo: string, mensaje: string) =>
  new ErrorDominio('VALIDACION', 'Revisa los datos ingresados.', {
    campos: [{ campo, mensaje }],
  });

/** Siete días de lunes a domingo; cada tramo con la apertura antes del cierre (HH:MM). */
export function validarHorario(horario: Horario): void {
  if (horario.length !== 7 || horario.some((dia, i) => dia.day !== DIAS_SEMANA[i])) {
    throw invalido('hours', 'El horario debe tener los 7 días, de lunes a domingo y en ese orden.');
  }
  horario.forEach((dia, i) => {
    // HH:MM con ceros a la izquierda: comparar textos equivale a comparar horas.
    if (!dia.closed && dia.opensAt >= dia.closesAt) {
      throw invalido(
        `hours.${i}`,
        `El ${NOMBRE_DIA[dia.day]} la hora de apertura debe ser anterior a la de cierre.`,
      );
    }
  });
}

/** Igualdad día a día, para auditar solo cambios reales (FR-029). */
export function mismoHorario(a: Horario, b: Horario): boolean {
  return (
    a.length === b.length &&
    a.every((dia, i) => {
      const otro = b[i]!;
      if (dia.day !== otro.day || dia.closed !== otro.closed) return false;
      return (
        dia.closed ||
        otro.closed ||
        (dia.opensAt === otro.opensAt && dia.closesAt === otro.closesAt)
      );
    })
  );
}

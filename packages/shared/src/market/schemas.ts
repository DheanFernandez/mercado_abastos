import { z } from 'zod';
import { longitud, objeto, objetoEdicion, objetoEstricto, texto } from '../zod-comun.js';
import { motivoTextoSchema } from '../auth/schemas.js';
import { DIAS_SEMANA, ESTADOS_PUESTO, type DiaSemana } from './enums.js';

// Reglas de la spec 002 (FR-001, FR-003, FR-006, FR-014, FR-019 a FR-021) y data-model.md.
// Mensajes en español que nombran el campo (FR-031).

const entre = (nombre: string, min: number, max: number) =>
  texto(nombre)
    .trim()
    .refine(
      (valor) => longitud(valor) >= min && longitud(valor) <= max,
      `${nombre} debe tener entre ${min} y ${max} caracteres.`,
    );

/** Texto opcional: `null`, ausente o solo espacios se guardan como `null`. */
const textoOpcional = (nombre: string, max: number) =>
  z
    .union([texto(nombre), z.null()], { error: `${nombre} debe ser un texto.` })
    .transform((valor) => (valor === null || valor.trim() === '' ? null : valor.trim()))
    .refine(
      (valor) => valor === null || longitud(valor) <= max,
      `${nombre} no puede tener más de ${max} caracteres.`,
    );

const uuid = (nombre: string) => z.uuid({ error: `${nombre} no es un identificador válido.` });

// ---------- Sectores ----------

const nombreSector = entre('El nombre del sector', 2, 50);
const descripcionSector = textoOpcional('La descripción', 200);

export const sectorSchema = objetoEstricto({
  name: nombreSector,
  description: descripcionSector.optional(),
});

export const edicionSectorSchema = objetoEdicion({
  name: nombreSector.optional(),
  description: descripcionSector.optional(),
});

// ---------- Puestos ----------

export const codigoPuestoSchema = texto('El código')
  .trim()
  .regex(
    /^[A-Za-z0-9-]{2,12}$/,
    'El código debe tener de 2 a 12 caracteres: letras sin tilde, dígitos o guion.',
  )
  .transform((valor) => valor.toUpperCase());

export const numeroPuestoSchema = texto('El número')
  .trim()
  .regex(
    /^[A-Za-z0-9-]{1,10}$/,
    'El número debe tener de 1 a 10 caracteres: letras sin tilde, dígitos o guion.',
  )
  .transform((valor) => valor.toUpperCase());

export const estadoPuestoSchema = z.enum(ESTADOS_PUESTO, {
  error: 'El estado debe ser ACTIVO, INACTIVO o SUSPENDIDO.',
});

export const puestoSchema = objetoEstricto({
  code: codigoPuestoSchema,
  sectorId: uuid('El sector'),
  number: numeroPuestoSchema,
});

/** El código no se edita (FR-004): un campo `code` se rechaza como desconocido. */
export const edicionPuestoSchema = objetoEdicion({
  sectorId: uuid('El sector').optional(),
  number: numeroPuestoSchema.optional(),
});

export const cambioEstadoPuestoSchema = objetoEstricto({
  status: estadoPuestoSchema,
  reason: motivoTextoSchema.optional(),
});

export const asignacionSchema = objetoEstricto({
  merchantId: z.union([uuid('El comerciante'), z.null()], {
    error: (issue) =>
      issue.input === undefined
        ? 'El comerciante es obligatorio (usa null para quitarlo).'
        : 'El comerciante no es un identificador válido.',
  }),
  reason: motivoTextoSchema.optional(),
});

/** Filtros de GET /stalls (query string). */
export const filtroPlanoSchema = objeto({
  sectorId: uuid('El sector').optional(),
  status: estadoPuestoSchema.optional(),
});

// ---------- Tienda ----------

const NOMBRE_DIA: Record<DiaSemana, string> = {
  LUNES: 'lunes',
  MARTES: 'martes',
  MIERCOLES: 'miércoles',
  JUEVES: 'jueves',
  VIERNES: 'viernes',
  SABADO: 'sábado',
  DOMINGO: 'domingo',
};

const hora = z
  .string({ error: 'La hora debe ser un texto con formato HH:MM.' })
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'La hora debe tener formato HH:MM (00:00 a 23:59).');

const diaSchema = z.enum(DIAS_SEMANA, { error: 'El día no es válido.' });

export const diaHorarioSchema = z
  .discriminatedUnion(
    'closed',
    [
      z.strictObject({ day: diaSchema, closed: z.literal(true) }),
      z.strictObject({
        day: diaSchema,
        closed: z.literal(false),
        opensAt: hora,
        closesAt: hora,
      }),
    ],
    { error: 'Cada día debe indicar si está cerrado o su hora de apertura y de cierre.' },
  )
  .superRefine((dia, ctx) => {
    // HH:MM con ceros a la izquierda: la comparación de textos coincide con la de horas.
    if (!dia.closed && dia.opensAt >= dia.closesAt) {
      ctx.addIssue({
        code: 'custom',
        message: `El ${NOMBRE_DIA[dia.day]} la hora de apertura debe ser anterior a la de cierre.`,
      });
    }
  });

/** Siete días, de LUNES a DOMINGO y en ese orden (FR-020, research R9). */
export const horarioSchema = z
  .array(diaHorarioSchema, { error: 'El horario debe ser una lista de días.' })
  .length(7, 'El horario debe tener los 7 días de la semana.')
  .refine(
    (dias) => dias.every((dia, i) => dia.day === DIAS_SEMANA[i]),
    'El horario debe ir de lunes a domingo, en ese orden.',
  );

export const tiendaSchema = objetoEstricto({
  name: entre('El nombre de la tienda', 2, 60),
  description: textoOpcional('La descripción', 500),
  hours: horarioSchema,
});

export const aperturaTiendaSchema = objetoEstricto({
  isOpen: z.boolean({ error: 'Indica si la tienda queda abierta (true) o cerrada (false).' }),
});

export type SectorInput = z.output<typeof sectorSchema>;
export type EdicionSectorInput = z.output<typeof edicionSectorSchema>;
export type PuestoInput = z.output<typeof puestoSchema>;
export type EdicionPuestoInput = z.output<typeof edicionPuestoSchema>;
export type CambioEstadoPuestoInput = z.output<typeof cambioEstadoPuestoSchema>;
export type AsignacionInput = z.output<typeof asignacionSchema>;
export type FiltroPlanoInput = z.output<typeof filtroPlanoSchema>;
export type DiaHorario = z.output<typeof diaHorarioSchema>;
export type Horario = z.output<typeof horarioSchema>;
export type TiendaInput = z.output<typeof tiendaSchema>;
export type AperturaTiendaInput = z.output<typeof aperturaTiendaSchema>;

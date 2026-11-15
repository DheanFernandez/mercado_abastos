import { Inject, Injectable } from '@nestjs/common';
import { AccionAuditoria } from '@mercado/shared';

/** Fallo que cuenta para el bloqueo por email: una acción con su causa en `details.causa`. */
export interface CriterioFallo {
  accion: AccionAuditoria;
  causa: string;
}

export interface ConsultaFallos {
  email: string;
  usuarioId: string | null;
  desde: Date;
  fallos: CriterioFallo[];
  reinicios: AccionAuditoria[];
}

export interface ConsultasAuditoria {
  contarFallos(consulta: ConsultaFallos): Promise<number>;
}

export const CONSULTAS_AUDITORIA = Symbol('CONSULTAS_AUDITORIA');

// Research R5: qué cuenta como fallo y qué reinicia el recuento.
const FALLOS: CriterioFallo[] = [
  { accion: AccionAuditoria.LOGIN_FALLIDO, causa: 'CREDENCIALES' },
  // Las cuentas pendientes cuentan igual, para no revelar que existen (corrección de R5).
  { accion: AccionAuditoria.LOGIN_FALLIDO, causa: 'PENDIENTE' },
  { accion: AccionAuditoria.CONTRASENA_CAMBIADA, causa: 'CONTRASENA_ACTUAL' },
];
const REINICIOS: AccionAuditoria[] = [
  AccionAuditoria.LOGIN_OK,
  AccionAuditoria.RECUPERACION_USADA,
  AccionAuditoria.CUENTA_ACTIVADA,
];

/**
 * Respaldo del bloqueo por email cuando Redis no está disponible (research R5, principio V): cuenta
 * con la auditoría los fallos del email desde `desde`, posteriores al último reinicio del usuario.
 */
@Injectable()
export class ContarFallosRecientes {
  constructor(@Inject(CONSULTAS_AUDITORIA) private readonly consultas: ConsultasAuditoria) {}

  contarFallosRecientes(
    emailNormalizado: string,
    usuarioId: string | null,
    desde: Date,
  ): Promise<number> {
    return this.consultas.contarFallos({
      email: emailNormalizado,
      usuarioId,
      desde,
      fallos: FALLOS,
      reinicios: REINICIOS,
    });
  }
}

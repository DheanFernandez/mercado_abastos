import type { LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { emailSchema, contrasenaSchema, nombreSchema, telefonoSchema } from '@mercado/shared';
import { LoggerSeguro } from '../common/logging/logger-seguro.js';
import { baseSchema } from '../config/env.schema.js';
import { SembrarAdminUseCase } from '../modules/auth/application/sembrar-admin.use-case.js';
import { SemillaAdminModule } from '../modules/auth/semilla-admin.module.js';

/**
 * Variables que usa la semilla, y solo esas (FR-023, research R11): la conexión a PostgreSQL, los
 * parámetros de argon2id (opcionales, con los mínimos de OWASP por defecto) y los datos del admin,
 * con las validaciones de FR-005. No exige REDIS_URL, JWT_SECRET ni las demás de la API.
 */
const variablesSemilla = baseSchema
  .pick({
    DATABASE_URL: true,
    ARGON2_MEMORY_KIB: true,
    ARGON2_TIME_COST: true,
    ARGON2_PARALLELISM: true,
  })
  .extend({
    SEED_ADMIN_EMAIL: emailSchema,
    SEED_ADMIN_NAME: nombreSchema,
    SEED_ADMIN_PHONE: telefonoSchema,
    SEED_ADMIN_PASSWORD: contrasenaSchema,
  });

/** Error de la semilla. Su mensaje solo nombra variables y emails, nunca contraseñas. */
export class ErrorSemilla extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ErrorSemilla';
  }
}

export interface OpcionesSemilla {
  env: Record<string, string | undefined>;
  /** Dónde se escribe el resultado para quien ejecuta el script. */
  salida: (linea: string) => void;
  /** Logger de NestJS; por defecto `LoggerSeguro` solo con avisos y errores. */
  logger?: LoggerService;
}

/**
 * Crea el admin inicial si no existe (FR-023). Si el email ya es de un admin, no hace nada; si es de
 * una cuenta con otro rol, tampoco la modifica, pero falla (`ErrorSemilla`) para que el script
 * termine con código 1. Nunca escribe la contraseña: ni en la salida, ni en los logs, ni en la
 * auditoría (SC-008).
 */
export async function sembrarAdmin(opciones: OpcionesSemilla): Promise<'CREADO' | 'EXISTENTE'> {
  const variables = variablesSemilla.safeParse(opciones.env);
  if (!variables.success) {
    // Solo la variable y el mensaje; `issue.input` contendría el valor.
    const problemas = variables.error.issues.map(
      (issue) => `  - ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new ErrorSemilla(`Variables de la semilla inválidas:\n${problemas.join('\n')}`);
  }
  const config = variables.data;

  const app = await NestFactory.createApplicationContext(SemillaAdminModule.con(config), {
    logger: opciones.logger ?? new LoggerSeguro({ logLevels: ['error', 'warn'] }),
  });
  try {
    const { resultado, usuario } = await app.get(SembrarAdminUseCase).ejecutar({
      email: config.SEED_ADMIN_EMAIL,
      nombre: config.SEED_ADMIN_NAME,
      telefono: config.SEED_ADMIN_PHONE,
      contrasena: config.SEED_ADMIN_PASSWORD,
    });
    if (resultado === 'CREADO') {
      opciones.salida(`Admin inicial creado: ${usuario.email} (id ${usuario.id}).`);
    } else if (usuario.rol === 'ADMIN') {
      opciones.salida(`El admin ${usuario.email} ya existía: no se cambió nada.`);
    } else {
      throw new ErrorSemilla(
        `Ya existe una cuenta ${usuario.rol} con el email ${usuario.email}: no se cambió nada. ` +
          'Usa otro SEED_ADMIN_EMAIL.',
      );
    }
    return resultado;
  } finally {
    await app.close();
  }
}

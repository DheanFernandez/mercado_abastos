import type { LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { emailSchema, contrasenaSchema, nombreSchema, telefonoSchema } from '@mercado/shared';
import { z } from 'zod';
import { LoggerSeguro } from '../common/logging/logger-seguro.js';
import { parseEnv } from '../config/env.schema.js';
import { SembrarAdminUseCase } from '../modules/auth/application/sembrar-admin.use-case.js';
import { SemillaAdminModule } from '../modules/auth/semilla-admin.module.js';

/** Datos del admin inicial (FR-023, research R11), con las validaciones de FR-005. */
const variablesSemilla = z.object({
  SEED_ADMIN_EMAIL: emailSchema,
  SEED_ADMIN_NAME: nombreSchema,
  SEED_ADMIN_PHONE: telefonoSchema,
  SEED_ADMIN_PASSWORD: contrasenaSchema,
});

/** Error de las variables SEED_ADMIN_*. Su mensaje solo nombra variables, nunca sus valores. */
export class ErrorSemilla extends Error {
  constructor(problemas: string[]) {
    super(
      'Variables del admin inicial inválidas:\n' +
        problemas.map((problema) => `  - ${problema}`).join('\n'),
    );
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
 * Crea el admin inicial si no existe (FR-023). Lee las variables SEED_ADMIN_* y la configuración de
 * la API (DATABASE_URL, ARGON2_*). Nunca escribe la contraseña: ni en la salida, ni en los logs,
 * ni en la auditoría (SC-008).
 */
export async function sembrarAdmin(opciones: OpcionesSemilla): Promise<'CREADO' | 'EXISTENTE'> {
  const variables = variablesSemilla.safeParse(opciones.env);
  if (!variables.success) {
    // Solo la variable y el mensaje; `issue.input` contendría el valor.
    throw new ErrorSemilla(
      variables.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  const config = parseEnv(opciones.env);

  const app = await NestFactory.createApplicationContext(SemillaAdminModule.con(config), {
    logger: opciones.logger ?? new LoggerSeguro({ logLevels: ['error', 'warn'] }),
  });
  try {
    const { resultado, usuario } = await app.get(SembrarAdminUseCase).ejecutar({
      email: variables.data.SEED_ADMIN_EMAIL,
      nombre: variables.data.SEED_ADMIN_NAME,
      telefono: variables.data.SEED_ADMIN_PHONE,
      contrasena: variables.data.SEED_ADMIN_PASSWORD,
    });
    if (resultado === 'CREADO') {
      opciones.salida(`Admin inicial creado: ${usuario.email} (id ${usuario.id}).`);
    } else if (usuario.rol === 'ADMIN') {
      opciones.salida(`El admin ${usuario.email} ya existía: no se cambió nada.`);
    } else {
      opciones.salida(
        `Ya existe una cuenta ${usuario.rol} con el email ${usuario.email}: no se cambió nada. ` +
          'Usa otro SEED_ADMIN_EMAIL.',
      );
    }
    return resultado;
  } finally {
    await app.close();
  }
}

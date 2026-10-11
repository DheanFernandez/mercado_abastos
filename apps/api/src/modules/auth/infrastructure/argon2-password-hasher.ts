import { randomBytes } from 'node:crypto';
import type { OnModuleInit } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import type { AppConfig } from '../../../config/env.schema.js';
import type { PasswordHasher } from '../application/ports/password-hasher.js';
import { Semaforo } from './semaforo.js';

/** Funciones de `@node-rs/argon2` que usa el adaptador; las pruebas pueden sustituirlas. */
export interface MotorArgon2 {
  hash(contrasena: string, opciones: Parameters<typeof hash>[1]): Promise<string>;
  verify(hash: string, contrasena: string): Promise<boolean>;
}

const MOTOR_REAL: MotorArgon2 = { hash, verify };

// `Algorithm` de @node-rs/argon2 es un `const enum` ambiental, que no se puede usar con
// isolatedModules: su valor Argon2id es 2.
const ARGON2ID = 2 as NonNullable<Parameters<typeof hash>[1]>['algorithm'];

/** Render Free tiene 512 MB: 4 cálculos a la vez como máximo por instancia (research R4). */
export const MAX_CALCULOS_SIMULTANEOS = 4;

/**
 * argon2id en formato PHC (FR-039, research R4). Los parámetros vienen de ARGON2_* y quedan
 * dentro de cada hash, así que cambiarlos no invalida las contraseñas existentes.
 */
export class Argon2PasswordHasher implements PasswordHasher, OnModuleInit {
  private readonly semaforo = new Semaforo(MAX_CALCULOS_SIMULTANEOS);
  private readonly opciones: Parameters<typeof hash>[1];
  private hashFicticio?: Promise<string>;

  constructor(
    config: Pick<AppConfig, 'ARGON2_MEMORY_KIB' | 'ARGON2_TIME_COST' | 'ARGON2_PARALLELISM'>,
    private readonly motor: MotorArgon2 = MOTOR_REAL,
  ) {
    this.opciones = {
      algorithm: ARGON2ID,
      memoryCost: config.ARGON2_MEMORY_KIB,
      timeCost: config.ARGON2_TIME_COST,
      parallelism: config.ARGON2_PARALLELISM,
    };
  }

  /** Precalcula el hash ficticio al arrancar, para que el primer login no tarde el doble. */
  async onModuleInit(): Promise<void> {
    await this.ficticio();
  }

  hashear(contrasena: string): Promise<string> {
    return this.semaforo.ejecutar(() => this.motor.hash(contrasena, this.opciones));
  }

  async verificar(hashGuardado: string, contrasena: string): Promise<boolean> {
    try {
      return await this.semaforo.ejecutar(() => this.motor.verify(hashGuardado, contrasena));
    } catch {
      // Un hash con formato inválido nunca coincide.
      return false;
    }
  }

  /** FR-009: mismo coste que una verificación real, para que un email inexistente no se note. */
  async verificarFicticio(contrasena: string): Promise<false> {
    await this.verificar(await this.ficticio(), contrasena);
    return false;
  }

  private ficticio(): Promise<string> {
    this.hashFicticio ??= this.hashear(randomBytes(32).toString('base64url'));
    return this.hashFicticio;
  }
}

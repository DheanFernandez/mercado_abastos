import type { Database } from './database.module.js';

/** Transacción de Drizzle en curso. Los puertos la reciben para escribir junto con el caso de uso. */
export type DbTx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Lo que acepta un repositorio para ejecutar consultas: la BD o una transacción abierta. */
export type Ejecutor = Database | DbTx;

/**
 * Puerto para que la capa de aplicación abra transacciones sin depender de Drizzle (y se pueda
 * probar sin BD). Lo provee `DatabaseModule`.
 */
export interface Transacciones {
  ejecutar<T>(trabajo: (tx: DbTx) => Promise<T>): Promise<T>;
}

export const TRANSACCIONES = Symbol('TRANSACCIONES');

/**
 * Ejecuta `trabajo` en una transacción: si lanza, todo se revierte (incluida la auditoría,
 * FR-038). Devuelve lo que devuelva `trabajo`.
 */
export function enTransaccion<T>(db: Database, trabajo: (tx: DbTx) => Promise<T>): Promise<T> {
  return db.transaction(trabajo);
}

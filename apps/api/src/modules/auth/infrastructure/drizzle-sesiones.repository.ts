import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, lte } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type { DbTx } from '../../../database/transaction.js';
import type {
  DatosNuevaSesion,
  SesionConUsuario,
  SesionesRepository,
} from '../application/ports/sesiones.repository.js';
import type { MotivoRevocacion } from '../domain/catalogos.js';
import { INTERVALO_ACTIVIDAD_MS } from '../domain/sesion.js';
import { sha256Hex } from './hash-token.js';
import { authRefreshTokens, authSessions, users } from './schema.js';

@Injectable()
export class DrizzleSesionesRepository implements SesionesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async crear(datos: DatosNuevaSesion, tx?: DbTx): Promise<void> {
    const escribir = async (t: DbTx) => {
      const { sesion } = datos;
      await t.insert(authSessions).values({
        id: sesion.id,
        userId: sesion.usuarioId,
        createdAt: sesion.creadaEn,
        lastActivityAt: sesion.ultimaActividadEn,
        idleTimeoutSeconds: sesion.inactividadSegundos,
        absoluteExpiresAt: sesion.venceEn,
        ip: datos.ip,
        userAgent: datos.userAgent?.slice(0, 300) ?? null,
      });
      await t.insert(authRefreshTokens).values({
        sessionId: sesion.id,
        tokenHash: sha256Hex(datos.refreshToken),
        createdAt: sesion.creadaEn,
      });
    };
    await (tx ? escribir(tx) : this.db.transaction(escribir));
  }

  async buscarConUsuario(sesionId: string): Promise<SesionConUsuario | null> {
    const [fila] = await this.db
      .select({
        sesion: authSessions,
        usuario: { id: users.id, rol: users.role, estado: users.status },
      })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(eq(authSessions.id, sesionId));
    if (!fila) return null;
    const { sesion } = fila;
    return {
      sesion: {
        id: sesion.id,
        usuarioId: sesion.userId,
        creadaEn: sesion.createdAt,
        ultimaActividadEn: sesion.lastActivityAt,
        inactividadSegundos: sesion.idleTimeoutSeconds,
        venceEn: sesion.absoluteExpiresAt,
        revocadaEn: sesion.revokedAt,
        motivoRevocacion: sesion.revokeReason,
      },
      usuario: fila.usuario,
    };
  }

  async tocarActividad(sesionId: string, ahora: Date): Promise<void> {
    await this.db
      .update(authSessions)
      .set({ lastActivityAt: ahora })
      .where(
        and(
          eq(authSessions.id, sesionId),
          isNull(authSessions.revokedAt),
          lte(authSessions.lastActivityAt, new Date(ahora.getTime() - INTERVALO_ACTIVIDAD_MS)),
        ),
      );
  }

  async revocar(
    sesionId: string,
    motivo: MotivoRevocacion,
    ahora: Date,
    tx?: DbTx,
  ): Promise<boolean> {
    const filas = await (tx ?? this.db)
      .update(authSessions)
      .set({ revokedAt: ahora, revokeReason: motivo })
      .where(and(eq(authSessions.id, sesionId), isNull(authSessions.revokedAt)))
      .returning({ id: authSessions.id });
    return filas.length > 0;
  }

  async revocarTodas(
    usuarioId: string,
    motivo: MotivoRevocacion,
    ahora: Date,
    tx?: DbTx,
  ): Promise<string[]> {
    const filas = await (tx ?? this.db)
      .update(authSessions)
      .set({ revokedAt: ahora, revokeReason: motivo })
      .where(and(eq(authSessions.userId, usuarioId), isNull(authSessions.revokedAt)))
      .returning({ id: authSessions.id });
    return filas.map((fila) => fila.id);
  }
}

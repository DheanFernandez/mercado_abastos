import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, lte, ne } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type { DbTx } from '../../../database/transaction.js';
import type {
  DatosNuevaSesion,
  RefreshEncontrado,
  SesionConUsuario,
  SesionesRepository,
} from '../application/ports/sesiones.repository.js';
import type { MotivoRevocacion } from '../domain/catalogos.js';
import { INTERVALO_ACTIVIDAD_MS, type Sesion } from '../domain/sesion.js';
import { sha256Hex } from '../domain/hash-token.js';
import { authRefreshTokens, authSessions, users } from './schema.js';

function aSesion(fila: typeof authSessions.$inferSelect): Sesion {
  return {
    id: fila.id,
    usuarioId: fila.userId,
    creadaEn: fila.createdAt,
    ultimaActividadEn: fila.lastActivityAt,
    inactividadSegundos: fila.idleTimeoutSeconds,
    venceEn: fila.absoluteExpiresAt,
    revocadaEn: fila.revokedAt,
    motivoRevocacion: fila.revokeReason,
  };
}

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
    return fila ? { sesion: aSesion(fila.sesion), usuario: fila.usuario } : null;
  }

  async buscarPorRefresh(refreshToken: string): Promise<RefreshEncontrado | null> {
    const [fila] = await this.db
      .select({
        tokenId: authRefreshTokens.id,
        rotadoEn: authRefreshTokens.rotatedAt,
        sesion: authSessions,
        usuario: { id: users.id, rol: users.role, estado: users.status },
      })
      .from(authRefreshTokens)
      .innerJoin(authSessions, eq(authSessions.id, authRefreshTokens.sessionId))
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(eq(authRefreshTokens.tokenHash, sha256Hex(refreshToken)));
    return fila
      ? {
          tokenId: fila.tokenId,
          rotadoEn: fila.rotadoEn,
          sesion: aSesion(fila.sesion),
          usuario: fila.usuario,
        }
      : null;
  }

  async rotarRefresh(
    tokenId: string,
    sesionId: string,
    nuevoRefreshToken: string,
    ahora: Date,
    tx: DbTx,
  ): Promise<boolean> {
    // Si otro refresh rotó el token antes, este UPDATE espera a que confirme y luego no
    // encuentra la fila (rotated_at ya no es nulo): 0 filas = perdió la carrera.
    const rotados = await tx
      .update(authRefreshTokens)
      .set({ rotatedAt: ahora })
      .where(and(eq(authRefreshTokens.id, tokenId), isNull(authRefreshTokens.rotatedAt)))
      .returning({ id: authRefreshTokens.id });
    if (rotados.length === 0) return false;
    const [nuevo] = await tx
      .insert(authRefreshTokens)
      .values({ sessionId: sesionId, tokenHash: sha256Hex(nuevoRefreshToken), createdAt: ahora })
      .returning({ id: authRefreshTokens.id });
    await tx
      .update(authRefreshTokens)
      .set({ replacedById: nuevo!.id })
      .where(eq(authRefreshTokens.id, tokenId));
    return true;
  }

  async registrarActividad(sesionId: string, ahora: Date, tx: DbTx): Promise<void> {
    await tx
      .update(authSessions)
      .set({ lastActivityAt: ahora })
      .where(eq(authSessions.id, sesionId));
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
    exceptoSesionId?: string,
  ): Promise<string[]> {
    const filas = await (tx ?? this.db)
      .update(authSessions)
      .set({ revokedAt: ahora, revokeReason: motivo })
      .where(
        and(
          eq(authSessions.userId, usuarioId),
          isNull(authSessions.revokedAt),
          exceptoSesionId ? ne(authSessions.id, exceptoSesionId) : undefined,
        ),
      )
      .returning({ id: authSessions.id });
    return filas.map((fila) => fila.id);
  }
}

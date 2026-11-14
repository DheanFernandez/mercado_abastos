import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import { EstadoCuenta, Rol } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import { esViolacionUnica } from '../../../database/errores.js';
import type { DbTx } from '../../../database/transaction.js';
import type {
  FiltroListadoUsuarios,
  UsuariosRepository,
} from '../application/ports/usuarios.repository.js';
import type { NuevoUsuario, Usuario } from '../domain/usuario.js';
import { users } from './schema.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Clave del bloqueo consultivo que serializa suspensiones y cambios de rol (research R11b). */
const CLAVE_BLOQUEO_ESTADOS = 'auth:gestion-estados-cuenta';

type FilaUsuario = typeof users.$inferSelect;

function aUsuario(fila: FilaUsuario): Usuario {
  return {
    id: fila.id,
    email: fila.email,
    nombre: fila.name,
    telefono: fila.phone,
    rol: fila.role,
    estado: fila.status,
    passwordHash: fila.passwordHash,
    creadoVia: fila.createdVia,
    creadoPor: fila.createdBy,
    creadoEn: fila.createdAt,
    activadoEn: fila.activatedAt,
    contrasenaCambiadaEn: fila.passwordChangedAt,
  };
}

@Injectable()
export class DrizzleUsuariosRepository implements UsuariosRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async buscarPorId(id: string, tx?: DbTx): Promise<Usuario | null> {
    // Un id que no es un UUID no existe (y PostgreSQL rechazaría convertirlo).
    if (!UUID.test(id)) return null;
    const [fila] = await (tx ?? this.db).select().from(users).where(eq(users.id, id));
    return fila ? aUsuario(fila) : null;
  }

  async buscarResumenes(
    ids: readonly string[],
  ): Promise<{ id: string; nombre: string; email: string; estado: EstadoCuenta }[]> {
    const validos = ids.filter((id) => UUID.test(id));
    if (validos.length === 0) return [];
    return this.db
      .select({ id: users.id, nombre: users.name, email: users.email, estado: users.status })
      .from(users)
      .where(inArray(users.id, validos));
  }

  async listar(filtro: FiltroListadoUsuarios): Promise<{ items: Usuario[]; total: number }> {
    const condiciones: SQL[] = [];
    if (filtro.texto) {
      // Los comodines de LIKE escritos por el admin se buscan como texto.
      const patron = `%${filtro.texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      condiciones.push(or(ilike(users.name, patron), ilike(users.email, patron))!);
    }
    if (filtro.rol) condiciones.push(eq(users.role, filtro.rol));
    if (filtro.estado) condiciones.push(eq(users.status, filtro.estado));
    const donde = condiciones.length > 0 ? and(...condiciones) : undefined;

    const [filas, [conteo]] = await Promise.all([
      this.db
        .select()
        .from(users)
        .where(donde)
        .orderBy(desc(users.createdAt), asc(users.id))
        .limit(filtro.limite)
        .offset(filtro.desplazamiento),
      this.db.select({ total: count() }).from(users).where(donde),
    ]);
    return { items: filas.map(aUsuario), total: conteo?.total ?? 0 };
  }

  async buscarPorEmail(email: string, tx?: DbTx): Promise<Usuario | null> {
    const [fila] = await (tx ?? this.db).select().from(users).where(eq(users.email, email));
    return fila ? aUsuario(fila) : null;
  }

  async buscarPorIdParaActualizar(id: string, tx: DbTx): Promise<Usuario | null> {
    if (!UUID.test(id)) return null;
    const [fila] = await tx.select().from(users).where(eq(users.id, id)).for('update');
    return fila ? aUsuario(fila) : null;
  }

  async insertar(usuario: NuevoUsuario, tx?: DbTx): Promise<Usuario> {
    try {
      const [fila] = await (tx ?? this.db).insert(users).values(aFila(usuario)).returning();
      return aUsuario(fila!);
    } catch (error) {
      throw traducirEmailEnUso(error);
    }
  }

  async insertarSiNoExiste(usuario: NuevoUsuario, tx: DbTx): Promise<Usuario | null> {
    const [fila] = await tx
      .insert(users)
      .values(aFila(usuario))
      .onConflictDoNothing({ target: users.email })
      .returning();
    return fila ? aUsuario(fila) : null;
  }

  async activar(id: string, passwordHash: string, ahora: Date, tx: DbTx): Promise<Usuario | null> {
    const [fila] = await tx
      .update(users)
      .set({
        status: EstadoCuenta.ACTIVA,
        passwordHash,
        activatedAt: ahora,
        updatedAt: sql`now()`,
      })
      .where(and(eq(users.id, id), eq(users.status, EstadoCuenta.PENDIENTE_ACTIVACION)))
      .returning();
    return fila ? aUsuario(fila) : null;
  }

  async restablecerContrasena(
    id: string,
    passwordHash: string,
    ahora: Date,
    tx: DbTx,
  ): Promise<Usuario | null> {
    const [fila] = await tx
      .update(users)
      .set({ passwordHash, passwordChangedAt: ahora, updatedAt: sql`now()` })
      .where(and(eq(users.id, id), eq(users.status, EstadoCuenta.ACTIVA)))
      .returning();
    return fila ? aUsuario(fila) : null;
  }

  async corregir(
    id: string,
    campos: Partial<Pick<Usuario, 'nombre' | 'telefono' | 'email'>>,
    tx: DbTx,
  ): Promise<Usuario> {
    try {
      const [fila] = await tx
        .update(users)
        .set({
          name: campos.nombre,
          phone: campos.telefono,
          email: campos.email,
          updatedAt: sql`now()`,
        })
        .where(eq(users.id, id))
        .returning();
      return aUsuario(fila!);
    } catch (error) {
      throw traducirEmailEnUso(error);
    }
  }

  async cambiarRol(id: string, rol: Rol, tx: DbTx): Promise<Usuario> {
    const [fila] = await tx
      .update(users)
      .set({ role: rol, updatedAt: sql`now()` })
      .where(eq(users.id, id))
      .returning();
    return aUsuario(fila!);
  }

  async cambiarEstado(id: string, estado: EstadoCuenta, tx: DbTx): Promise<Usuario> {
    const [fila] = await tx
      .update(users)
      .set({ status: estado, updatedAt: sql`now()` })
      .where(eq(users.id, id))
      .returning();
    return aUsuario(fila!);
  }

  async bloquearGestionDeEstados(tx: DbTx): Promise<void> {
    // Se libera solo al terminar la transacción (commit o rollback).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${CLAVE_BLOQUEO_ESTADOS}))`);
  }

  async contarAdminsActivos(excluirId: string, tx: DbTx): Promise<number> {
    const [fila] = await tx
      .select({ total: count() })
      .from(users)
      .where(
        and(
          eq(users.role, Rol.ADMIN),
          eq(users.status, EstadoCuenta.ACTIVA),
          ne(users.id, excluirId),
        ),
      );
    return fila?.total ?? 0;
  }
}

function aFila(usuario: NuevoUsuario): typeof users.$inferInsert {
  return {
    email: usuario.email,
    name: usuario.nombre,
    phone: usuario.telefono,
    role: usuario.rol,
    status: usuario.estado,
    passwordHash: usuario.passwordHash,
    createdVia: usuario.creadoVia,
    createdBy: usuario.creadoPor,
    activatedAt: usuario.activadoEn ?? null,
  };
}

/** UNIQUE(email) → EMAIL_EN_USO (FR-003); cualquier otro error se propaga tal cual. */
function traducirEmailEnUso(error: unknown): unknown {
  return esViolacionUnica(error, 'users_email_unique')
    ? new ErrorDominio('EMAIL_EN_USO', 'Este email ya está registrado.')
    : error;
}

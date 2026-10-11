import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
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

  async insertar(usuario: NuevoUsuario, tx?: DbTx): Promise<Usuario> {
    try {
      const [fila] = await (tx ?? this.db)
        .insert(users)
        .values({
          email: usuario.email,
          name: usuario.nombre,
          phone: usuario.telefono,
          role: usuario.rol,
          status: usuario.estado,
          passwordHash: usuario.passwordHash,
          createdVia: usuario.creadoVia,
          createdBy: usuario.creadoPor,
          activatedAt: usuario.activadoEn ?? null,
        })
        .returning();
      return aUsuario(fila!);
    } catch (error) {
      if (esViolacionUnica(error, 'users_email_unique')) {
        throw new ErrorDominio('EMAIL_EN_USO', 'Este email ya está registrado.');
      }
      throw error;
    }
  }
}

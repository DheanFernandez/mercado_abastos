import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import { esViolacionUnica } from '../../../database/errores.js';
import type { DbTx } from '../../../database/transaction.js';
import type { UsuariosRepository } from '../application/ports/usuarios.repository.js';
import type { NuevoUsuario, Usuario } from '../domain/usuario.js';
import { users } from './schema.js';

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
    const [fila] = await (tx ?? this.db).select().from(users).where(eq(users.id, id));
    return fila ? aUsuario(fila) : null;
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

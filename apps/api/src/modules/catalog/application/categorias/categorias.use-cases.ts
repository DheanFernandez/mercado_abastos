import { Inject, Injectable } from '@nestjs/common';
import type { CategoriaInput, EdicionCategoriaInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type Transacciones } from '../../../../database/transaction.js';
import type { Categoria } from '../../domain/tipos.js';
import { AuditoriaCatalogo, type Actor } from '../auditar.js';
import {
  CATEGORIAS_REPOSITORY,
  type CategoriasRepository,
} from '../ports/categorias.repository.js';

const noEncontrada = () => new ErrorDominio('NO_ENCONTRADO', 'No existe esa categoría.');

/** Alta de categoría (FR-001). Categoría y CATEGORIA_CREADA se confirman juntas (FR-026). */
@Injectable()
export class CrearCategoriaUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(CATEGORIAS_REPOSITORY) private readonly categorias: CategoriasRepository,
    private readonly auditoria: AuditoriaCatalogo,
  ) {}

  ejecutar(datos: CategoriaInput, actor: Actor, ctx: ContextoPeticion): Promise<Categoria> {
    return this.transacciones.ejecutar(async (tx) => {
      const categoria = await this.categorias.insertar({ nombre: datos.name.trim() }, tx);
      await this.auditoria.registrar(
        {
          accion: 'CATEGORIA_CREADA',
          entidad: 'CATEGORIA',
          entidadId: categoria.id,
          detalles: { nombre: categoria.nombre },
        },
        actor,
        ctx,
        tx,
      );
      return categoria;
    });
  }
}

/**
 * Lista de categorías por nombre (FR-001, FR-002): el admin ve todas; el comerciante solo las activas,
 * para elegirlas al crear o editar un producto.
 */
@Injectable()
export class ListarCategoriasUseCase {
  constructor(@Inject(CATEGORIAS_REPOSITORY) private readonly categorias: CategoriasRepository) {}

  ejecutar(actor: Actor): Promise<Categoria[]> {
    return this.categorias.listar({ soloActivas: actor.rol !== 'ADMIN' });
  }
}

/**
 * Renombrar y/o activar o desactivar (FR-001). Con la categoría bloqueada, solo se escribe y audita lo
 * que cambia de verdad: pedir el estado o el nombre que ya tiene responde 200 sin cambios.
 */
@Injectable()
export class EditarCategoriaUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(CATEGORIAS_REPOSITORY) private readonly categorias: CategoriasRepository,
    private readonly auditoria: AuditoriaCatalogo,
  ) {}

  ejecutar(
    id: string,
    datos: EdicionCategoriaInput,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<Categoria> {
    return this.transacciones.ejecutar(async (tx) => {
      const actual = await this.categorias.bloquearParaActualizar(id, tx);
      if (!actual) throw noEncontrada();

      const campos: Partial<Pick<Categoria, 'nombre' | 'activa'>> = {};
      if (datos.name !== undefined && datos.name.trim() !== actual.nombre) {
        campos.nombre = datos.name.trim();
      }
      if (datos.isActive !== undefined && datos.isActive !== actual.activa) {
        campos.activa = datos.isActive;
      }
      if (Object.keys(campos).length === 0) return actual;

      const nueva = await this.categorias.actualizar(id, campos, tx);
      if (campos.nombre !== undefined) {
        await this.auditoria.registrar(
          {
            accion: 'CATEGORIA_RENOMBRADA',
            entidad: 'CATEGORIA',
            entidadId: id,
            detalles: { antes: actual.nombre, despues: nueva.nombre },
          },
          actor,
          ctx,
          tx,
        );
      }
      if (campos.activa !== undefined) {
        await this.auditoria.registrar(
          {
            accion: campos.activa ? 'CATEGORIA_ACTIVADA' : 'CATEGORIA_DESACTIVADA',
            entidad: 'CATEGORIA',
            entidadId: id,
            detalles: { nombre: nueva.nombre },
          },
          actor,
          ctx,
          tx,
        );
      }
      return nueva;
    });
  }
}

import type { Categoria as CategoriaDto } from '@mercado/shared';
import type { Categoria } from '../domain/tipos.js';

// Conversión de las entidades de catalog a los DTOs de contracts/openapi.yaml de la 003.

export const aCategoriaDto = (categoria: Categoria): CategoriaDto => ({
  id: categoria.id,
  name: categoria.nombre,
  isActive: categoria.activa,
});

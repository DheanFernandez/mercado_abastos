import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  categoriaSchema,
  edicionCategoriaSchema,
  type Categoria,
  type CategoriaInput,
  type EdicionCategoriaInput,
} from '@mercado/shared';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { InvalidaCatalogo } from '../../../common/http/invalidar-catalogo.js';
import { ESQUEMA_ERROR, esquemaOpenApi } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import {
  UsuarioActual,
  type UsuarioAutenticado,
} from '../../auth/presentation/decorators/usuario-actual.decorator.js';
import {
  CrearCategoriaUseCase,
  EditarCategoriaUseCase,
  ListarCategoriasUseCase,
} from '../application/categorias/categorias.use-cases.js';
import { aCategoriaDto } from './dto.js';

/** Categorías globales: las gestiona el ADMIN y las elige el COMERCIANTE (FR-001, FR-002, FR-025). */
@ApiTags('categories')
@ApiBearerAuth()
@Controller('categories')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
@InvalidaCatalogo()
export class CategoriesController {
  constructor(
    private readonly listarCategorias: ListarCategoriasUseCase,
    private readonly crearCategoria: CrearCategoriaUseCase,
    private readonly editarCategoria: EditarCategoriaUseCase,
  ) {}

  @Get()
  @Roles('ADMIN', 'COMERCIANTE')
  @ApiOperation({
    operationId: 'listarCategorias',
    summary: 'ADMIN ve todas; COMERCIANTE solo las activas (FR-001, FR-002)',
  })
  async listar(@UsuarioActual() actor: UsuarioAutenticado): Promise<Categoria[]> {
    return (await this.listarCategorias.ejecutar(actor)).map(aCategoriaDto);
  }

  @Post()
  @Roles('ADMIN')
  @HttpCode(201)
  @ApiOperation({ operationId: 'crearCategoria', summary: 'Alta de categoría activa (FR-001)' })
  @ApiBody({ schema: esquemaOpenApi(categoriaSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`NOMBRE_EN_USO`', schema: ESQUEMA_ERROR })
  async crear(
    @Body(new ZodValidationPipe(categoriaSchema)) body: CategoriaInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Categoria> {
    return aCategoriaDto(await this.crearCategoria.ejecutar(body, actor, ctx));
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiOperation({
    operationId: 'editarCategoria',
    summary: 'Renombrar y/o activar o desactivar (FR-001)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(edicionCategoriaSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`NOMBRE_EN_USO`', schema: ESQUEMA_ERROR })
  async editar(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(edicionCategoriaSchema)) body: EdicionCategoriaInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Categoria> {
    return aCategoriaDto(await this.editarCategoria.ejecutar(id, body, actor, ctx));
  }
}

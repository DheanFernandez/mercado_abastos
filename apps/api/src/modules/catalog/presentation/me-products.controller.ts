import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  ajusteStockSchema,
  confirmarImagenSchema,
  edicionProductoSchema,
  estadoProductoRequestSchema,
  filtroProductosSchema,
  permisoSubidaSchema,
  productoSchema,
  type AjusteStockInput,
  type ConfirmarImagenInput,
  type ImagenProducto,
  type PermisoSubida,
  type PermisoSubidaInput,
  type EdicionProductoInput,
  type EstadoProductoRequest,
  type FiltroProductosInput,
  type Producto,
  type ProductoInput,
  type ProductoResumen,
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
  CambiarEstadoProductoUseCase,
  CrearProductoUseCase,
  EditarProductoUseCase,
  ListarProductosUseCase,
  VerProductoUseCase,
} from '../application/productos/productos.use-cases.js';
import {
  ConfirmarImagenProductoUseCase,
  MarcarImagenPrincipalUseCase,
  PermisoSubidaImagenProductoUseCase,
  QuitarImagenProductoUseCase,
} from '../application/imagenes/imagenes.use-cases.js';
import { AjustarStockUseCase } from '../application/stock/ajustar-stock.use-case.js';
import { aImagenDto, aProductoDto, aProductoResumenDto } from './dto.js';

const PUESTO_AJENO = {
  status: 403,
  description:
    '`ACCESO_DENEGADO`: rol no permitido, o puesto ajeno, inexistente o recién quitado (RB-01). ' +
    'Respuesta idéntica en los tres últimos casos, sin `details`; no hay cambios y se audita.',
  schema: ESQUEMA_ERROR,
};

/**
 * Productos de los puestos del comerciante (FR-004 a FR-012, FR-022 a FR-025). El cuerpo se valida
 * (400) antes de comprobar la propiedad del puesto (403): el pipe corre antes del caso de uso (FR-024).
 */
@ApiTags('me-products')
@ApiBearerAuth()
@Roles('COMERCIANTE')
@Controller('me/stalls/:stallId/products')
@ApiParam({ name: 'stallId', format: 'uuid' })
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@ApiResponse(PUESTO_AJENO)
@InvalidaCatalogo()
export class MeProductsController {
  constructor(
    private readonly listarProductos: ListarProductosUseCase,
    private readonly crearProducto: CrearProductoUseCase,
    private readonly verProducto: VerProductoUseCase,
    private readonly editarProducto: EditarProductoUseCase,
    private readonly cambiarEstado: CambiarEstadoProductoUseCase,
    private readonly ajustarStockProducto: AjustarStockUseCase,
    private readonly permisoSubida: PermisoSubidaImagenProductoUseCase,
    private readonly confirmarImagen: ConfirmarImagenProductoUseCase,
    private readonly marcarPrincipal: MarcarImagenPrincipalUseCase,
    private readonly quitarImagen: QuitarImagenProductoUseCase,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listarProductos',
    summary: 'Productos del puesto con imagen principal (FR-009)',
  })
  async listar(
    @Param('stallId') stallId: string,
    @Query(new ZodValidationPipe(filtroProductosSchema)) filtro: FiltroProductosInput,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<ProductoResumen[]> {
    return (await this.listarProductos.ejecutar(stallId, filtro, comerciante, ctx)).map(
      aProductoResumenDto,
    );
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ operationId: 'crearProducto', summary: 'Crea un producto ACTIVO (FR-004)' })
  @ApiBody({ schema: esquemaOpenApi(productoSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description:
      '`NOMBRE_EN_USO`, u `OPERACION_NO_PERMITIDA` con `regla: PUESTO_NO_ACTIVO` o `CATEGORIA_INACTIVA`',
    schema: ESQUEMA_ERROR,
  })
  async crear(
    @Param('stallId') stallId: string,
    @Body(new ZodValidationPipe(productoSchema)) body: ProductoInput,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Producto> {
    return aProductoDto(await this.crearProducto.ejecutar(stallId, body, comerciante, ctx));
  }

  @Get(':productId')
  @ApiOperation({ operationId: 'verProducto', summary: 'Producto con sus imágenes (FR-023)' })
  @ApiParam({ name: 'productId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  async ver(
    @Param('stallId') stallId: string,
    @Param('productId') productId: string,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Producto> {
    return aProductoDto(await this.verProducto.ejecutar(stallId, productId, comerciante, ctx));
  }

  @Patch(':productId')
  @ApiOperation({
    operationId: 'editarProducto',
    summary: 'Edita nombre, descripción, categoría, presentación y precio (FR-008)',
  })
  @ApiParam({ name: 'productId', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(edicionProductoSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`NOMBRE_EN_USO` u `OPERACION_NO_PERMITIDA`',
    schema: ESQUEMA_ERROR,
  })
  async editar(
    @Param('stallId') stallId: string,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(edicionProductoSchema)) body: EdicionProductoInput,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Producto> {
    return aProductoDto(
      await this.editarProducto.ejecutar(stallId, productId, body, comerciante, ctx),
    );
  }

  @Put(':productId/status')
  @ApiOperation({
    operationId: 'cambiarEstadoProducto',
    summary: 'Activa o desactiva; el mismo estado responde 200 sin cambios (FR-006)',
  })
  @ApiParam({ name: 'productId', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(estadoProductoRequestSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_NO_ACTIVO`',
    schema: ESQUEMA_ERROR,
  })
  async cambiarEstadoProducto(
    @Param('stallId') stallId: string,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(estadoProductoRequestSchema)) body: EstadoProductoRequest,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Producto> {
    return aProductoDto(
      await this.cambiarEstado.ejecutar(stallId, productId, body.status, comerciante, ctx),
    );
  }

  @Put(':productId/stock')
  @ApiOperation({
    operationId: 'ajustarStock',
    summary:
      'Fija el stock con motivo; el mismo valor responde 200 sin cambios ni auditoría (FR-012)',
  })
  @ApiParam({ name: 'productId', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(ajusteStockSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_NO_ACTIVO`',
    schema: ESQUEMA_ERROR,
  })
  async ajustarStock(
    @Param('stallId') stallId: string,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(ajusteStockSchema)) body: AjusteStockInput,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Producto> {
    return aProductoDto(
      await this.ajustarStockProducto.ejecutar(stallId, productId, body, comerciante, ctx),
    );
  }

  @Post(':productId/images/upload-url')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'permisoSubidaImagenProducto',
    summary: 'Emite la URL firmada de subida de una imagen (FR-015)',
  })
  @ApiParam({ name: 'productId', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(permisoSubidaSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_NO_ACTIVO` o `LIMITE_IMAGENES`',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({ status: 503, description: '`SERVICIO_NO_DISPONIBLE`', schema: ESQUEMA_ERROR })
  async permisoSubidaImagen(
    @Param('stallId') stallId: string,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(permisoSubidaSchema)) body: PermisoSubidaInput,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<PermisoSubida> {
    return this.permisoSubida.ejecutar(stallId, productId, body, comerciante, ctx);
  }

  @Post(':productId/images')
  @ApiOperation({
    operationId: 'confirmarImagenProducto',
    summary:
      'Registra la imagen subida; repetir la misma ruta responde 200 con la existente (FR-016)',
  })
  @ApiParam({ name: 'productId', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(confirmarImagenSchema) })
  @ApiResponse({ status: 201, description: 'Registrada' })
  @ApiResponse({ status: 200, description: 'Ya registrada' })
  @ApiResponse({
    status: 400,
    description: '`VALIDACION`: ruta ajena o mal formada, objeto inexistente o inválido',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_NO_ACTIVO` o `LIMITE_IMAGENES`',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({ status: 503, description: '`SERVICIO_NO_DISPONIBLE`', schema: ESQUEMA_ERROR })
  async confirmar(
    @Param('stallId') stallId: string,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(confirmarImagenSchema)) body: ConfirmarImagenInput,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ImagenProducto> {
    const { imagen, creada } = await this.confirmarImagen.ejecutar(
      stallId,
      productId,
      body,
      comerciante,
      ctx,
    );
    res.status(creada ? 201 : 200);
    return aImagenDto(imagen);
  }

  @Put(':productId/images/:imageId/primary')
  @ApiOperation({
    operationId: 'marcarImagenPrincipal',
    summary: 'Designa la imagen principal; siempre hay exactamente una (FR-017)',
  })
  @ApiParam({ name: 'productId', format: 'uuid' })
  @ApiParam({ name: 'imageId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_NO_ACTIVO`',
    schema: ESQUEMA_ERROR,
  })
  async principal(
    @Param('stallId') stallId: string,
    @Param('productId') productId: string,
    @Param('imageId') imageId: string,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Producto> {
    return aProductoDto(
      await this.marcarPrincipal.ejecutar(stallId, productId, imageId, comerciante, ctx),
    );
  }

  @Delete(':productId/images/:imageId')
  @ApiOperation({
    operationId: 'quitarImagenProducto',
    summary: 'Desasocia la imagen y borra su objeto; otra pasa a ser la principal (FR-018)',
  })
  @ApiParam({ name: 'productId', format: 'uuid' })
  @ApiParam({ name: 'imageId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_NO_ACTIVO`',
    schema: ESQUEMA_ERROR,
  })
  async quitar(
    @Param('stallId') stallId: string,
    @Param('productId') productId: string,
    @Param('imageId') imageId: string,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Producto> {
    return aProductoDto(
      await this.quitarImagen.ejecutar(stallId, productId, imageId, comerciante, ctx),
    );
  }
}

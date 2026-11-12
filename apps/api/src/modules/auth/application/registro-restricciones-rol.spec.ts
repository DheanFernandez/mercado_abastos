import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { RegistroRestriccionesRol } from './registro-restricciones-rol.js';

const TX = { soy: 'la transacción' } as never;
const DATOS = { usuarioId: 'u1', rolActual: 'COMERCIANTE', rolNuevo: 'REPARTIDOR' } as const;

describe('RegistroRestriccionesRol (research R2 de la 002)', () => {
  it('FR-016 sin restricciones registradas no rechaza nada (comportamiento de la 001)', async () => {
    await expect(new RegistroRestriccionesRol().comprobar(DATOS, TX)).resolves.toBeUndefined();
  });

  it('FR-016 ejecuta las restricciones en orden de registro, con los datos y la transacción', async () => {
    const registro = new RegistroRestriccionesRol();
    const orden: string[] = [];
    registro.registrar('a', async (datos, tx) => {
      orden.push(`a:${datos.usuarioId}:${tx === TX}`);
      return null;
    });
    registro.registrar('b', async () => {
      orden.push('b');
      return null;
    });

    await registro.comprobar(DATOS, TX);

    expect(orden).toEqual(['a:u1:true', 'b']);
  });

  it('FR-016 la primera restricción que falla rechaza con OPERACION_NO_PERMITIDA y su regla; las siguientes no se ejecutan', async () => {
    const registro = new RegistroRestriccionesRol();
    const siguiente = vi.fn().mockResolvedValue(null);
    registro.registrar('mercado', async () => ({
      regla: 'COMERCIANTE_CON_PUESTOS',
      mensaje: 'Tiene puestos asociados.',
    }));
    registro.registrar('otra', siguiente);

    const error = await registro.comprobar(DATOS, TX).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ErrorDominio);
    expect(error).toMatchObject({
      codigo: 'OPERACION_NO_PERMITIDA',
      message: 'Tiene puestos asociados.',
      details: { regla: 'COMERCIANTE_CON_PUESTOS' },
    });
    expect(siguiente).not.toHaveBeenCalled();
  });

  it('FR-016 no admite dos restricciones con el mismo nombre (evita registrarla dos veces)', () => {
    const registro = new RegistroRestriccionesRol();
    registro.registrar('mercado', async () => null);
    expect(() => registro.registrar('mercado', async () => null)).toThrow(/mercado/);
  });
});

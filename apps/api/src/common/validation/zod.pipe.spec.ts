import { registroSchema } from '@mercado/shared';
import { AppException } from '../http/app-exception.js';
import { ZodValidationPipe } from './zod.pipe.js';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(registroSchema);

  it('devuelve el valor ya validado y normalizado', () => {
    expect(
      pipe.transform({
        name: 'Ana',
        email: ' ANA@mail.com',
        phone: '987 654 321',
        password: 'clave-segura',
        role: 'ADMIN',
      }),
    ).toEqual({ name: 'Ana', email: 'ana@mail.com', phone: '987654321', password: 'clave-segura' });
  });

  it('FR-041 convierte errores zod en 400 VALIDACION con details.campos [{ campo, mensaje }]', () => {
    const error = (() => {
      try {
        pipe.transform({ name: 'Ana', email: 'ana@', phone: '987654321', password: '1234567' });
      } catch (e) {
        return e;
      }
    })();

    expect(error).toBeInstanceOf(AppException);
    const app = error as AppException;
    expect(app.statusCode).toBe(400);
    expect(app.codigo).toBe('VALIDACION');
    expect(app.message).toBe('Revisa los datos ingresados.');
    expect(app.details).toEqual({
      campos: [
        { campo: 'email', mensaje: 'El email no tiene un formato válido.' },
        { campo: 'password', mensaje: 'La contraseña debe tener al menos 8 caracteres.' },
      ],
    });
  });
});

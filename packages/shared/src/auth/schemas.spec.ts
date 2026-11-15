import { describe, expect, it } from 'vitest';
import { aCamposDeError } from '../validacion.js';
import {
  altaUsuarioSchema,
  cambioRolSchema,
  correccionUsuarioSchema,
  loginSchema,
  motivoSchema,
  perfilSchema,
  registroSchema,
} from './schemas.js';

const registroValido = {
  name: 'Ana Quispe',
  email: 'ana@mail.com',
  phone: '987654321',
  password: 'clave-segura',
};

function campos(schema: { safeParse: (v: unknown) => any }, valor: unknown) {
  const result = schema.safeParse(valor);
  expect(result.success).toBe(false);
  return aCamposDeError(result.error);
}

describe('esquemas de auth', () => {
  it('FR-003 normaliza el email con trim y minúsculas', () => {
    expect(loginSchema.parse({ email: '  Ana@Mail.COM ', password: 'x' }).email).toBe(
      'ana@mail.com',
    );
    expect(registroSchema.parse({ ...registroValido, email: ' ANA@mail.com' }).email).toBe(
      'ana@mail.com',
    );
  });

  it('FR-005 rechaza nombre fuera de 2–100, email inválido, teléfono que no sea 9 dígitos empezando por 9 y contraseña fuera de 8–128', () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ name: 'A' }, 'name'],
      [{ name: 'A'.repeat(101) }, 'name'],
      [{ name: '   ' }, 'name'],
      [{ email: 'ana@' }, 'email'],
      [{ email: `${'a'.repeat(250)}@x.pe` }, 'email'],
      [{ phone: '887654321' }, 'phone'],
      [{ phone: '98765432' }, 'phone'],
      [{ phone: '9876543210' }, 'phone'],
      [{ phone: '98765432a' }, 'phone'],
      [{ password: '1234567' }, 'password'],
      [{ password: 'x'.repeat(129) }, 'password'],
    ];
    for (const [cambio, campo] of casos) {
      expect(campos(registroSchema, { ...registroValido, ...cambio }).map((c) => c.campo)).toEqual([
        campo,
      ]);
    }
    expect(registroSchema.safeParse({ ...registroValido, name: 'Al' }).success).toBe(true);
    expect(registroSchema.safeParse({ ...registroValido, password: 'x'.repeat(128) }).success).toBe(
      true,
    );
  });

  it('FR-005 cuenta la contraseña por puntos de código y admite espacios, tildes y emojis', () => {
    // 7 emojis = 14 unidades UTF-16 pero 7 caracteres: debe rechazarse.
    expect(registroSchema.safeParse({ ...registroValido, password: '😀'.repeat(7) }).success).toBe(
      false,
    );
    expect(registroSchema.safeParse({ ...registroValido, password: '😀'.repeat(8) }).success).toBe(
      true,
    );
    // 128 emojis = 256 unidades UTF-16 pero 128 caracteres: se acepta.
    expect(
      registroSchema.safeParse({ ...registroValido, password: '😀'.repeat(128) }).success,
    ).toBe(true);
    const conEspacios = '  ñandú con tilde  ';
    expect(registroSchema.parse({ ...registroValido, password: conEspacios }).password).toBe(
      conEspacios,
    );
  });

  it('FR-005 elimina espacios del teléfono', () => {
    expect(registroSchema.parse({ ...registroValido, phone: ' 987 654 321 ' }).phone).toBe(
      '987654321',
    );
  });

  it('FR-026 motivo de 5 a 500 caracteres', () => {
    expect(motivoSchema.safeParse({ reason: 'abcd' }).success).toBe(false);
    expect(motivoSchema.safeParse({ reason: '   abcd   ' }).success).toBe(false);
    expect(motivoSchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
    expect(motivoSchema.parse({ reason: '  Fraude  ' }).reason).toBe('Fraude');
    expect(motivoSchema.safeParse({ reason: 'x'.repeat(500) }).success).toBe(true);
  });

  it('FR-024 rol gestionable solo COMERCIANTE, REPARTIDOR o ADMIN', () => {
    for (const role of ['COMERCIANTE', 'REPARTIDOR', 'ADMIN']) {
      expect(cambioRolSchema.safeParse({ role }).success).toBe(true);
    }
    for (const role of ['CLIENTE', 'admin', '', undefined]) {
      expect(cambioRolSchema.safeParse({ role }).success).toBe(false);
    }
    expect(
      altaUsuarioSchema.safeParse({ ...registroValido, password: undefined, role: 'CLIENTE' })
        .success,
    ).toBe(false);
  });

  it('FR-021 el alta por el admin rechaza un campo password (el admin nunca fija la contraseña)', () => {
    const alta = { name: 'Rosa Quispe', email: 'rosa@mail.com', phone: '987654321', role: 'ADMIN' };
    expect(altaUsuarioSchema.safeParse(alta).success).toBe(true);
    expect(campos(altaUsuarioSchema, { ...alta, password: 'clave-del-admin' })).toEqual([
      { campo: 'password', mensaje: expect.stringContaining('password') },
    ]);
  });

  it('FR-006 el registro descarta un rol enviado', () => {
    expect(registroSchema.parse({ ...registroValido, role: 'ADMIN' })).not.toHaveProperty('role');
  });

  it('FR-028 el perfil y la corrección rechazan campos no editables o vacíos', () => {
    expect(campos(perfilSchema, { name: 'Ana', email: 'otro@mail.com' })).toEqual([
      { campo: 'email', mensaje: expect.stringContaining('email') },
    ]);
    expect(perfilSchema.safeParse({}).success).toBe(false);
    expect(correccionUsuarioSchema.safeParse({ role: 'ADMIN' }).success).toBe(false);
    expect(correccionUsuarioSchema.parse({ email: ' Nuevo@Mail.com' }).email).toBe(
      'nuevo@mail.com',
    );
  });

  it('FR-041 los mensajes de error están en español y nombran el campo', () => {
    const nombres: Record<string, RegExp> = {
      name: /nombre/i,
      email: /email/i,
      phone: /teléfono/i,
      password: /contraseña/i,
    };
    const errores = campos(registroSchema, {});
    expect(errores.map((e) => e.campo).sort()).toEqual(['email', 'name', 'password', 'phone']);
    for (const { campo, mensaje } of errores) {
      expect(mensaje).toMatch(nombres[campo]);
      expect(mensaje).not.toMatch(/invalid|expected|received|undefined|string/i);
    }
    const invalidos = campos(registroSchema, {
      name: 5,
      email: 'x',
      phone: 'x',
      password: '1',
    });
    for (const { campo, mensaje } of invalidos) {
      expect(mensaje).toMatch(nombres[campo]);
      expect(mensaje).not.toMatch(/invalid|expected|received|undefined|string/i);
    }
    const raiz = campos(registroSchema, null);
    expect(raiz).toHaveLength(1);
    expect(raiz[0].mensaje).not.toMatch(/invalid|expected|received/i);
  });
});

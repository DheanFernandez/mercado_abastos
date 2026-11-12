/** Hash de contraseñas con argon2id (FR-039, research R4). */
export interface PasswordHasher {
  hashear(contrasena: string): Promise<string>;
  verificar(hash: string, contrasena: string): Promise<boolean>;
  /** Verifica contra un hash ficticio, para que un email inexistente tarde lo mismo (FR-009). */
  verificarFicticio(contrasena: string): Promise<false>;
}

export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');

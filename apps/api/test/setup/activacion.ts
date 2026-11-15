import type { AppPrueba } from './test-app.js';

const ENLACE = /\/activar#t=([A-Za-z0-9_-]{43})/;

/**
 * Espera (hasta 5 s) el correo de activación enviado a `email` y devuelve el token del enlace.
 * Con `distintoDe`, espera a que llegue un enlace nuevo (tras un reenvío o una corrección).
 */
export async function esperarToken(
  t: AppPrueba,
  email: string,
  distintoDe?: string,
): Promise<string> {
  const limite = Date.now() + 5000;
  for (;;) {
    const token = ENLACE.exec((await t.esperarCorreo(email)).texto)?.[1];
    if (!token) throw new Error(`El correo para ${email} no trae un enlace /activar#t=`);
    if (token !== distintoDe) return token;
    if (Date.now() > limite) throw new Error(`No llegó un enlace nuevo para ${email} en 5 s`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

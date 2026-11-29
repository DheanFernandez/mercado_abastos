// Redacción de secretos en logs y mensajes de error (FR-037, FR-039, SC-008). El log nunca debe
// contener contraseñas, tokens, cookies ni cabeceras Authorization, aunque lleguen por error.

const REDACTADO = '[redactado]';

const CLAVES_SECRETAS = [
  'password',
  'contrasena',
  'token',
  'cookie',
  'authorization',
  'secret',
  'apikey',
];

const PATRONES: [RegExp, string][] = [
  // URLs (pueden llevar usuario y contraseña).
  [/[a-z][a-z0-9+.-]*:\/\/[^\s)'"\]]+/gi, REDACTADO],
  // Authorization: Bearer <token>
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, `Bearer ${REDACTADO}`],
  // JWT sueltos (header.payload.firma en base64url).
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, REDACTADO],
  // Tokens de acceso de Mercado Pago (APP_USR-… / TEST-…).
  [/\b(?:APP_USR|TEST)-[A-Za-z0-9-]{16,}/g, REDACTADO],
  // Cookie de refresh.
  [/((?:__Secure-)?mr_rt=)[^;\s"']+/g, `$1${REDACTADO}`],
  // "password":"…", password=…, refreshToken: … (JSON, query o clave=valor).
  [
    /(["']?[\w-]*(?:password|contrasena|token|secret|api[-_]?key)[\w-]*["']?\s*[:=]\s*)("(?:[^"\\]|\\.)*"|'[^']*'|[^\s,;&}]+)/gi,
    `$1"${REDACTADO}"`,
  ],
];

/** Sustituye en un texto URLs, tokens, cookies de sesión y valores de claves secretas. */
export function redactSecrets(message: string): string {
  return PATRONES.reduce((texto, [patron, reemplazo]) => texto.replace(patron, reemplazo), message);
}

function esClaveSecreta(clave: string): boolean {
  const normalizada = clave.toLowerCase().replace(/[-_\s]/g, '');
  return CLAVES_SECRETAS.some((fragmento) => normalizada.includes(fragmento));
}

/** Copia de un valor con las claves secretas sustituidas y los textos redactados, a cualquier nivel. */
export function redactarValor(valor: unknown): unknown {
  if (typeof valor === 'string') return redactSecrets(valor);
  if (Array.isArray(valor)) return valor.map(redactarValor);
  if (valor instanceof Error) return redactSecrets(`${valor.name}: ${valor.message}`);
  if (valor !== null && typeof valor === 'object') {
    return Object.fromEntries(
      Object.entries(valor).map(([clave, interno]) => [
        clave,
        esClaveSecreta(clave) ? REDACTADO : redactarValor(interno),
      ]),
    );
  }
  return valor;
}

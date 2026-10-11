const ENTIDADES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapa un texto para insertarlo en el HTML de un correo. */
export function escaparHtml(texto: string): string {
  return texto.replace(/[&<>"']/g, (caracter) => ENTIDADES[caracter] ?? caracter);
}

/** Correo sencillo y legible en el celular: saludo, párrafos, botón con el enlace y aviso final. */
export function maquetar(datos: {
  nombre: string;
  parrafos: string[];
  boton: string;
  enlace: string;
  aviso: string;
}): string {
  const enlace = escaparHtml(datos.enlace);
  return [
    '<!doctype html><html lang="es"><body style="margin:0;padding:16px;font-family:Arial,sans-serif;color:#1f2937">',
    `<p>Hola, ${escaparHtml(datos.nombre)}:</p>`,
    ...datos.parrafos.map((parrafo) => `<p>${escaparHtml(parrafo)}</p>`),
    `<p><a href="${enlace}" style="display:inline-block;padding:12px 20px;background:#15803d;color:#fff;text-decoration:none;border-radius:6px">${escaparHtml(datos.boton)}</a></p>`,
    `<p style="font-size:13px;color:#6b7280">Si el botón no funciona, copia este enlace en el navegador:<br>${enlace}</p>`,
    `<p style="font-size:13px;color:#6b7280">${escaparHtml(datos.aviso)}</p>`,
    '</body></html>',
  ].join('');
}

/** Une la URL de la web con una ruta y el token en el fragmento (research R4). */
export function enlaceConToken(appWebUrl: string, ruta: string, token: string): string {
  return `${appWebUrl.replace(/\/$/, '')}${ruta}#t=${token}`;
}

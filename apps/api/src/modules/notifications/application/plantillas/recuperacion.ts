import type { Correo } from '../email-sender.port.js';
import { enlaceConToken, maquetar } from './html.js';

/** Correo con el enlace para restablecer la contraseña (FR-018). */
export function plantillaRecuperacion(datos: {
  appWebUrl: string;
  nombre: string;
  token: string;
  minutosValidez: number;
}): Omit<Correo, 'para'> {
  const enlace = enlaceConToken(datos.appWebUrl, '/restablecer', datos.token);
  const parrafos = [
    'Recibimos una solicitud para restablecer la contraseña de tu cuenta de AyacuchoMarket.',
    'Puedes elegir una contraseña nueva con este enlace.',
  ];
  const aviso = `El enlace es de un solo uso y vence en ${datos.minutosValidez} minutos. Si no lo pediste, ignora este correo: tu contraseña no cambia.`;
  return {
    asunto: 'Restablece tu contraseña de AyacuchoMarket',
    tipo: 'recuperacion',
    html: maquetar({
      nombre: datos.nombre,
      parrafos,
      boton: 'Elegir contraseña nueva',
      enlace,
      aviso,
    }),
    texto: [`Hola, ${datos.nombre}:`, '', ...parrafos, '', enlace, '', aviso].join('\n'),
  };
}

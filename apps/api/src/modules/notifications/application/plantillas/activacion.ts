import type { Correo } from '../email-sender.port.js';
import { enlaceConToken, maquetar } from './html.js';

/** Correo con el enlace para activar una cuenta creada por el admin (FR-021). */
export function plantillaActivacion(datos: {
  appWebUrl: string;
  nombre: string;
  token: string;
  horasValidez: number;
}): Omit<Correo, 'para'> {
  const enlace = enlaceConToken(datos.appWebUrl, '/activar', datos.token);
  const parrafos = [
    'Se creó una cuenta para ti en el Mercado de Abastos.',
    'Para empezar a usarla, define tu contraseña con este enlace.',
  ];
  const aviso = `El enlace es de un solo uso y vence en ${datos.horasValidez} horas. Si no esperabas este correo, ignóralo.`;
  return {
    asunto: 'Activa tu cuenta del Mercado de Abastos',
    tipo: 'activacion',
    html: maquetar({ nombre: datos.nombre, parrafos, boton: 'Activar mi cuenta', enlace, aviso }),
    texto: [`Hola, ${datos.nombre}:`, '', ...parrafos, '', enlace, '', aviso].join('\n'),
  };
}

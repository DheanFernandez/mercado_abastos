// 15 000 usuarios en 2 MINUTOS (spec 013): la misma sesión que usuarios-15k.js, con más llegadas por segundo.
// SOLO LOCAL.   pnpm load:usuarios-15k-rapido   (cluster de 4 workers con los ajustes de .env.load)
//
// Cuenta de sesiones (área bajo la curva de llegadas/s):
//   rampa 0→143/s en 15 s    → 15 × 143 / 2 =  1 072,5
//   143/s durante 90 s       → 90 × 143     = 12 870
//   bajada 143→0/s en 15 s   → 15 × 143 / 2 =  1 072,5
//                                     total = 15 015 planificadas en 2 min
// Tope exacto de 15 000 sesiones (las sobrantes se cuentan en `sesiones_sobrantes`, ver usuarios-15k.js).
// Pico esperado (ley de Little): 143 llegadas/s × ~14 s por sesión ≈ 2 000 usuarios simultáneos y
// 143 × 5 = ~715 peticiones/s. Se preasignan 2 200 VUs para no crearlos durante la medición.
import { guardarContraProduccion, resumen } from './lib/comun.js';
import sesion, { setup as setupSesiones, UMBRALES_SESIONES } from './usuarios-15k.js';

const MAX_VUS = 3000;
guardarContraProduccion(MAX_VUS, 120);

export const options = {
  discardResponseBodies: true,
  scenarios: {
    usuarios_rapido: {
      executor: 'ramping-arrival-rate',
      startRate: 0,
      timeUnit: '1s',
      preAllocatedVUs: 2200,
      maxVUs: MAX_VUS,
      stages: [
        { duration: '15s', target: 143 },
        { duration: '90s', target: 143 },
        { duration: '15s', target: 0 },
      ],
      gracefulStop: '60s',
    },
  },
  thresholds: UMBRALES_SESIONES,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  setupTimeout: '120s',
};

export const setup = setupSesiones;
export default sesion;

export function handleSummary(data) {
  const salida = resumen('usuarios-15k-rapido', data);
  if (__ENV.EVIDENCIA_DIR)
    salida[`${__ENV.EVIDENCIA_DIR}/resumen.json`] = JSON.stringify(data, null, 2);
  return salida;
}

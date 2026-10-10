/** Respuesta del endpoint GET /health de la API (liveness). */
export interface HealthStatus {
  status: 'ok';
}

/** Resultado de comprobar una dependencia en GET /health/ready. */
export interface DependencyCheck {
  status: 'ok' | 'error';
  latencyMs: number;
}

/** Respuesta del endpoint GET /health/ready de la API (readiness). */
export interface ReadinessStatus {
  status: 'ok' | 'error';
  checks: {
    database: DependencyCheck;
    redis: DependencyCheck;
  };
}

// Esquema de Drizzle (ver ADR-006). Cada spec añade aquí sus tablas, una por archivo del módulo dueño.
// drizzle-kit lee este archivo para generar las migraciones en supabase/migrations.
export * from '../../modules/auth/infrastructure/schema.js';
export * from '../../modules/audit/infrastructure/schema.js';
export * from '../../modules/market/infrastructure/schema.js';
export * from '../../modules/catalog/infrastructure/schema.js';
export * from '../../modules/orders/infrastructure/schema.js';
export * from '../../modules/inventory/infrastructure/schema.js';
export * from '../../modules/payments/infrastructure/schema.js';

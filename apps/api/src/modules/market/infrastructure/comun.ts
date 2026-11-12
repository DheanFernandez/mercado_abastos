/** Un id que no es UUID no existe (y PostgreSQL rechazaría convertirlo), como en el repositorio de usuarios. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const esUuid = (id: string): boolean => UUID.test(id);

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * `JSON.parse` que devuelve como `Date` los campos de fecha (los que terminan
 * en `At` o `Date`) que `JSON.stringify` pasó a texto. Para una ruta `/api`
 * que manda las mismas filas que antes llegaban como props de la página.
 */
export function parseJsonWithDates<T>(text: string): T {
  return JSON.parse(text, (key, value) =>
    typeof value === "string" && /(At|Date)$/.test(key) && ISO.test(value) ? new Date(value) : value,
  ) as T;
}

/**
 * Convierte la query string de un GET a `/api/v1/<herramienta>` en los
 * argumentos tipados que espera la herramienta, guiándose por su JSON Schema
 * (v165): números, booleanos y listas (parámetro repetido o separado por
 * comas). Lo que no está en el schema se ignora. Puro.
 */
export function queryToArgs(params: URLSearchParams, schema: Record<string, unknown>): Record<string, unknown> {
  const properties = (schema.properties ?? {}) as Record<string, { type?: string }>;
  const args: Record<string, unknown> = {};
  for (const [key, prop] of Object.entries(properties)) {
    const values = params.getAll(key).filter((v) => v !== "");
    if (values.length === 0) continue;
    switch (prop.type) {
      case "array":
        args[key] = values.flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);
        break;
      case "integer":
      case "number":
        args[key] = Number(values[0]);
        break;
      case "boolean":
        args[key] = values[0] === "true" || values[0] === "1";
        break;
      default:
        args[key] = values[0];
    }
  }
  return args;
}

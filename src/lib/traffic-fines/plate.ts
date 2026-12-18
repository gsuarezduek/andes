/**
 * Patentes argentinas: formato viejo (ABC123) y Mercosur (AB123CD). Los
 * portales piden las partes por separado.
 */
export type PlateParts =
  | { format: "old"; letters: string; numbers: string }
  | { format: "mercosur"; first: string; numbers: string; last: string };

/** Mayúsculas y sin espacios, guiones ni puntos. */
export function normalizePlate(plate: string): string {
  return plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Null si no es una patente argentina (ej. TEMP001, una de prueba). */
export function splitPlate(plate: string): PlateParts | null {
  const p = normalizePlate(plate);
  let m = /^([A-Z]{3})(\d{3})$/.exec(p);
  if (m) return { format: "old", letters: m[1], numbers: m[2] };
  m = /^([A-Z]{2})(\d{3})([A-Z]{2})$/.exec(p);
  if (m) return { format: "mercosur", first: m[1], numbers: m[2], last: m[3] };
  return null;
}

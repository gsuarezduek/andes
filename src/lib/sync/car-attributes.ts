/**
 * Caja y SUV de un modelo de VikRentCar (v156), a partir de lo que muestra la
 * web: las características ("Transmisión: Manual" / "Transmisión: Automática")
 * y las categorías ("SUV", "Automático", "Familiar"…). Plugin andes-sync
 * v1.11.0. Pura, testeada.
 *
 * `undefined` = el plugin no informó ese dato (viejo): el sync no toca lo guardado.
 */
export type CarAttributeInput = {
  name: string;
  characteristics?: string[] | null;
  categories?: string[] | null;
};

export type CarAttributes = {
  transmission?: "manual" | "automatic" | null;
  isSuv?: boolean;
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** Caja por el nombre del modelo ("Fiat Cronos 1.3 Automático"), o null. */
export function transmissionFromName(name: string): "automatic" | null {
  return /automatic[ao]/.test(norm(name)) ? "automatic" : null;
}

export function carAttributes(car: CarAttributeInput): CarAttributes {
  const out: CarAttributes = {};
  if (Array.isArray(car.characteristics) || Array.isArray(car.categories)) {
    const chars = (car.characteristics ?? []).map(norm);
    const cats = (car.categories ?? []).map(norm);
    const labeled = chars.map((c) => c.match(/transmision\s*:?\s*(manual|automatic)/)?.[1]).find(Boolean);
    if (labeled) out.transmission = labeled === "manual" ? "manual" : "automatic";
    else if (chars.includes("manual")) out.transmission = "manual";
    else if (chars.includes("automatico") || chars.includes("automatica") || cats.includes("automatico")) out.transmission = "automatic";
    else out.transmission = transmissionFromName(car.name);
  }
  if (Array.isArray(car.categories)) out.isSuv = car.categories.some((c) => norm(c) === "suv");
  return out;
}

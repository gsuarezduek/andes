/**
 * Pack de km de la web (opcionales de VikRentCar, "200km autos" / "200km
 * camionetas") contra el de Configuración → Condiciones (v194). El de Andes es
 * la fuente del bot, las plantillas y la entrega; el de la web lo cobra
 * VikRentCar a quien reserva online. Andes no escribe en WordPress, así que
 * si no coinciden solo se avisa. Puro, sin `server-only`.
 */

export type WebOptional = { name: string; cost: number | null; perDay: boolean };

export type KmPackKind = "car" | "truck";

/** Opcional de la web que es un pack de km (por el nombre) y de qué tipo de vehículo. */
export function kmPackKind(name: string): KmPackKind | null {
  const n = name.toLowerCase();
  if (!/\bkm\b|\d\s*km|kil[oó]metro/.test(n) || /seguro/.test(n)) return null;
  return /camioneta/.test(n) ? "truck" : "car";
}

export type WebKmPack = { name: string; cost: number | null; perDay: boolean };

/** El primer pack de km de cada tipo en el catálogo de la web. */
export function webKmPacks(optionals: WebOptional[]): Record<KmPackKind, WebKmPack | null> {
  const out: Record<KmPackKind, WebKmPack | null> = { car: null, truck: null };
  for (const o of optionals) {
    const kind = kmPackKind(o.name);
    if (kind && !out[kind]) out[kind] = { name: o.name, cost: o.cost, perDay: o.perDay };
  }
  return out;
}

export type KmPackMismatch = {
  kind: KmPackKind;
  /** Configuración → Condiciones (camionetas: si está vacío, el de autos, como en la entrega). */
  andes: number | null;
  web: WebKmPack;
  /** En la web se cobra por día: no se puede comparar con un precio por pack. */
  perDay: boolean;
};

/** Los tipos en que la web y Andes no dicen lo mismo. Sin pack en la web, no hay nada que comparar. */
export function kmPackMismatches(
  optionals: WebOptional[],
  andes: { kmPackPrice: number | null; kmPackPriceTruck: number | null },
): KmPackMismatch[] {
  const web = webKmPacks(optionals);
  const ours: Record<KmPackKind, number | null> = {
    car: andes.kmPackPrice,
    truck: andes.kmPackPriceTruck ?? andes.kmPackPrice,
  };
  const out: KmPackMismatch[] = [];
  for (const kind of ["car", "truck"] as const) {
    const w = web[kind];
    if (!w || w.cost == null) continue;
    const a = ours[kind];
    if (w.perDay || a == null || Math.abs(a - w.cost) >= 0.5) out.push({ kind, andes: a, web: w, perDay: w.perDay });
  }
  return out;
}

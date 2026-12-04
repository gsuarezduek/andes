/**
 * Traslado de un presupuesto según el lugar de retiro y de devolución, con la
 * misma regla que la web de VikRentCar (`VikRentCar::getLocFee` y
 * `site/controller.php`):
 *  1. Si retiro y devolución son lugares distintos y existe un costo "para
 *     cualquier par distinto" (`anyOneway`), manda ese (el más nuevo).
 *  2. Si no, el costo cargado para ese par exacto, o para el par al revés si
 *     está marcado `invert`.
 *  3. Si la cantidad de días tiene un monto propio (`losOverride`), se usa ese.
 *  4. Por día (`daily`) se multiplica por los días; al final se suma el IVA
 *     que la web agrega encima (`taxPercent`, 0 si los precios ya lo incluyen).
 * Sin costo cargado para el par, el traslado es 0.
 *
 * Los lugares de cada auto salen de su modelo (`WpCarPlaces`): así un auto
 * ofrece "Aeropuerto Mendoza Auto" y una camioneta "Aeropuerto Mendoza
 * Camioneta", cada uno con su costo. Lista vacía = todos los lugares.
 *
 * Pura y sin `server-only` a propósito: la usa el presupuestador del
 * Calendario (Client Component) para calcular al instante.
 */
import { placeCode } from "@/lib/place-code";

export type LocationPlace = { id: number; name: string; ordering: number };

export type LocationFee = {
  id: number;
  fromPlaceId: number;
  toPlaceId: number;
  daily: boolean;
  cost: number;
  taxPercent: number;
  invert: boolean;
  anyOneway: boolean;
  losOverride: { days: number; cost: number }[];
};

export type CarPlaces = { wpCarId: number; pickupPlaceIds: number[]; returnPlaceIds: number[] };

export type LocationCatalog = {
  places: LocationPlace[];
  fees: LocationFee[];
  carPlaces: CarPlaces[];
};

export const EMPTY_LOCATION_CATALOG: LocationCatalog = { places: [], fees: [], carPlaces: [] };

/** Lugares que ofrece un modelo para retirar o devolver, en el orden de la web.
 *  Sin modelo mapeado (`wpCarId` null, ej. autos de terceros) o sin lista
 *  cargada en VikRentCar: todos los lugares. */
export function placesForCar(
  catalog: LocationCatalog,
  wpCarId: number | null,
  kind: "pickup" | "return",
): LocationPlace[] {
  const sorted = [...catalog.places].sort((a, b) => a.ordering - b.ordering || a.id - b.id);
  const car = wpCarId == null ? null : catalog.carPlaces.find((c) => c.wpCarId === wpCarId);
  const ids = car ? (kind === "pickup" ? car.pickupPlaceIds : car.returnPlaceIds) : [];
  if (ids.length === 0) return sorted;
  const allowed = sorted.filter((p) => ids.includes(p.id));
  return allowed.length > 0 ? allowed : sorted;
}

/** Lugar por defecto (decisión del dueño): la oficina; si no hay, el primero. */
export function defaultPlaceId(places: LocationPlace[]): number | null {
  return (places.find((p) => placeCode(p.name) === "OFI") ?? places[0])?.id ?? null;
}

/** Costo cargado que aplica a un par retiro → devolución (ver reglas arriba). */
export function findLocationFee(fees: LocationFee[], fromId: number, toId: number): LocationFee | null {
  if (fromId !== toId) {
    const oneway = fees.filter((f) => f.anyOneway).sort((a, b) => b.id - a.id)[0];
    if (oneway) return oneway;
  }
  const sorted = [...fees].sort((a, b) => a.id - b.id);
  return (
    sorted.find(
      (f) =>
        (f.fromPlaceId === fromId && f.toPlaceId === toId) ||
        (f.invert && f.fromPlaceId === toId && f.toPlaceId === fromId),
    ) ?? null
  );
}

/** Importe de un costo para una cantidad de días, con IVA si la web lo suma. */
export function locationFeeAmount(fee: LocationFee, days: number): number {
  const override = fee.losOverride.find((o) => o.days === days);
  const base = override ? override.cost : fee.cost;
  const amount = fee.daily ? base * Math.max(1, days) : base;
  const withTax = amount * (1 + fee.taxPercent / 100);
  return Math.round(withTax * 100) / 100;
}

/** Traslado de un presupuesto: 0 si falta algún lugar o no hay costo para el par. */
export function quoteDeliveryFee(
  catalog: LocationCatalog,
  pickupPlaceId: number | null,
  returnPlaceId: number | null,
  days: number,
): number {
  if (pickupPlaceId == null || returnPlaceId == null) return 0;
  const fee = findLocationFee(catalog.fees, pickupPlaceId, returnPlaceId);
  return fee ? locationFeeAmount(fee, days) : 0;
}

/**
 * El traslado se cotiza aparte: alguno de los dos lugares es "Otro" (en
 * VikRentCar, "Otro (cotizar por WhatsApp o mail)", sin costo cargado) y no
 * hay costo para el par. En vez de "sin costo", el presupuesto dice "A cotizar".
 */
export function deliveryFeeToQuote(pickupName: string | null, returnName: string | null, fee: number): boolean {
  return fee <= 0 && (placeCode(pickupName) === "OTR" || placeCode(returnName) === "OTR");
}

const placeKey = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

/** Lugar del catálogo que nombró el cliente ("aeropuerto" → "Aeropuerto El Plumerillo"); null si ninguno coincide. */
export function matchPlaceId(places: { id: number; name: string }[], text: string | null): number | null {
  const wanted = text ? placeKey(text) : "";
  if (wanted.length < 3) return null;
  return (
    places.find((p) => placeKey(p.name) === wanted)?.id ??
    places.find((p) => placeKey(p.name).includes(wanted) || wanted.includes(placeKey(p.name)))?.id ??
    null
  );
}

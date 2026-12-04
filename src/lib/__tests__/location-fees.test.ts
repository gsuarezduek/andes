import { describe, expect, it } from "vitest";
import {
  defaultPlaceId,
  deliveryFeeToQuote,
  findLocationFee,
  locationFeeAmount,
  placesForCar,
  quoteDeliveryFee,
  type LocationCatalog,
  type LocationFee,
} from "../location-fees";

const OFFICE = 1;
const AIRPORT_CAR = 2;
const AIRPORT_TRUCK = 3;
const HOTEL = 4;

function fee(partial: Partial<LocationFee> & Pick<LocationFee, "id" | "fromPlaceId" | "toPlaceId" | "cost">): LocationFee {
  return { daily: false, taxPercent: 0, invert: false, anyOneway: false, losOverride: [], ...partial };
}

const catalog: LocationCatalog = {
  places: [
    { id: HOTEL, name: "Hotel en Ciudad de Mendoza Auto", ordering: 4 },
    { id: AIRPORT_TRUCK, name: "Aeropuerto Mendoza Camioneta", ordering: 3 },
    { id: AIRPORT_CAR, name: "Aeropuerto Mendoza Auto", ordering: 2 },
    { id: OFFICE, name: "Oficina Mendoza Ciudad", ordering: 1 },
  ],
  fees: [
    fee({ id: 10, fromPlaceId: AIRPORT_CAR, toPlaceId: AIRPORT_CAR, cost: 25_000 }),
    fee({ id: 11, fromPlaceId: AIRPORT_TRUCK, toPlaceId: AIRPORT_TRUCK, cost: 35_000 }),
    fee({ id: 12, fromPlaceId: AIRPORT_CAR, toPlaceId: OFFICE, cost: 12_500, invert: true }),
    fee({ id: 13, fromPlaceId: HOTEL, toPlaceId: OFFICE, cost: 8_000 }),
  ],
  carPlaces: [
    { wpCarId: 5, pickupPlaceIds: [OFFICE, AIRPORT_CAR, HOTEL], returnPlaceIds: [OFFICE, AIRPORT_CAR, HOTEL] },
    { wpCarId: 8, pickupPlaceIds: [OFFICE, AIRPORT_TRUCK], returnPlaceIds: [OFFICE, AIRPORT_TRUCK] },
    { wpCarId: 9, pickupPlaceIds: [], returnPlaceIds: [] },
  ],
};

describe("placesForCar", () => {
  it("filtra por los lugares del modelo, en el orden de la web", () => {
    expect(placesForCar(catalog, 5, "pickup").map((p) => p.id)).toEqual([OFFICE, AIRPORT_CAR, HOTEL]);
    expect(placesForCar(catalog, 8, "return").map((p) => p.id)).toEqual([OFFICE, AIRPORT_TRUCK]);
  });

  it("lista vacía, modelo sin cargar o auto sin modelo: todos los lugares", () => {
    const all = [OFFICE, AIRPORT_CAR, AIRPORT_TRUCK, HOTEL];
    expect(placesForCar(catalog, 9, "pickup").map((p) => p.id)).toEqual(all);
    expect(placesForCar(catalog, 99, "pickup").map((p) => p.id)).toEqual(all);
    expect(placesForCar(catalog, null, "pickup").map((p) => p.id)).toEqual(all);
  });
});

describe("defaultPlaceId", () => {
  it("elige la oficina aunque no sea la primera", () => {
    expect(defaultPlaceId([catalog.places[2]!, catalog.places[3]!])).toBe(OFFICE);
  });
  it("sin oficina, el primero; sin lugares, null", () => {
    expect(defaultPlaceId([catalog.places[1]!])).toBe(AIRPORT_TRUCK);
    expect(defaultPlaceId([])).toBeNull();
  });
});

describe("findLocationFee", () => {
  it("par exacto y par al revés solo con invert", () => {
    expect(findLocationFee(catalog.fees, AIRPORT_CAR, OFFICE)?.id).toBe(12);
    expect(findLocationFee(catalog.fees, OFFICE, AIRPORT_CAR)?.id).toBe(12);
    expect(findLocationFee(catalog.fees, HOTEL, OFFICE)?.id).toBe(13);
    expect(findLocationFee(catalog.fees, OFFICE, HOTEL)).toBeNull();
  });

  it("un costo 'cualquier par distinto' gana sobre los pares, pero no aplica al mismo lugar", () => {
    const fees = [...catalog.fees, fee({ id: 20, fromPlaceId: 0, toPlaceId: 0, cost: 50_000, anyOneway: true })];
    expect(findLocationFee(fees, AIRPORT_CAR, OFFICE)?.id).toBe(20);
    expect(findLocationFee(fees, AIRPORT_CAR, AIRPORT_CAR)?.id).toBe(10);
  });
});

describe("locationFeeAmount", () => {
  it("fijo, por día, con monto propio por cantidad de días y con IVA", () => {
    expect(locationFeeAmount(fee({ id: 1, fromPlaceId: 1, toPlaceId: 1, cost: 25_000 }), 4)).toBe(25_000);
    expect(locationFeeAmount(fee({ id: 1, fromPlaceId: 1, toPlaceId: 1, cost: 5_000, daily: true }), 4)).toBe(20_000);
    const los = fee({ id: 1, fromPlaceId: 1, toPlaceId: 1, cost: 25_000, losOverride: [{ days: 7, cost: 0 }] });
    expect(locationFeeAmount(los, 7)).toBe(0);
    expect(locationFeeAmount(los, 6)).toBe(25_000);
    expect(locationFeeAmount(fee({ id: 1, fromPlaceId: 1, toPlaceId: 1, cost: 10_000, taxPercent: 21 }), 1)).toBe(12_100);
  });
});

describe("quoteDeliveryFee", () => {
  it("auto y camioneta en el aeropuerto cuestan distinto; oficina, nada", () => {
    expect(quoteDeliveryFee(catalog, AIRPORT_CAR, AIRPORT_CAR, 3)).toBe(25_000);
    expect(quoteDeliveryFee(catalog, AIRPORT_TRUCK, AIRPORT_TRUCK, 3)).toBe(35_000);
    expect(quoteDeliveryFee(catalog, OFFICE, OFFICE, 3)).toBe(0);
    expect(quoteDeliveryFee(catalog, null, OFFICE, 3)).toBe(0);
  });
});

describe("deliveryFeeToQuote", () => {
  const OTHER = "Otro (cotizar por WhatsApp o mail)";
  it("'Otro' sin costo cargado se cotiza aparte", () => {
    expect(deliveryFeeToQuote(OTHER, "Oficina Mendoza Ciudad", 0)).toBe(true);
    expect(deliveryFeeToQuote("Oficina Mendoza Ciudad", OTHER, 0)).toBe(true);
  });
  it("con costo (cargado o escrito a mano), o sin 'Otro', no", () => {
    expect(deliveryFeeToQuote(OTHER, OTHER, 40_000)).toBe(false);
    expect(deliveryFeeToQuote("Oficina Mendoza Ciudad", "Oficina Mendoza Ciudad", 0)).toBe(false);
    expect(deliveryFeeToQuote(null, null, 0)).toBe(false);
  });
});

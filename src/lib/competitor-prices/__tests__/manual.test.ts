import { describe, it, expect } from "vitest";
import { latestManualPrice, cheapestManualPerCategory, type ManualCar, type ManualPrice } from "../manual";

function price(dailyPrice: number, currency: "ars" | "usd" = "ars", day = 1): ManualPrice {
  return { dailyPrice, currency, quotedAt: new Date(Date.UTC(2026, 10, day)), createdByName: "Ana", note: null };
}

describe("latestManualPrice", () => {
  it("devuelve el más reciente sin importar el orden", () => {
    const list = [price(100, "ars", 2), price(200, "ars", 5), price(150, "ars", 3)];
    expect(latestManualPrice(list)?.dailyPrice).toBe(200);
  });
  it("null si no hay precios", () => {
    expect(latestManualPrice([])).toBeNull();
  });
});

describe("cheapestManualPerCategory", () => {
  it("elige el más barato por categoría e ignora autos sin categoría o sin precio", () => {
    const cars: ManualCar[] = [
      { label: "Cronos", categoryId: "eco", current: price(50000) },
      { label: "Onix", categoryId: "eco", current: price(45000) },
      { label: "Corolla", categoryId: "med", current: price(70000) },
      { label: "Sin categoría", categoryId: null, current: price(1) },
      { label: "Sin precio", categoryId: "med", current: null },
    ];
    const best = cheapestManualPerCategory(cars);
    expect(best.get("eco")?.label).toBe("Onix");
    expect(best.get("med")?.label).toBe("Corolla");
    expect(best.size).toBe(2);
  });

  it("nunca compara pesos contra dólares: prefiere ARS aunque el USD sea un número menor", () => {
    const cars: ManualCar[] = [
      { label: "Hilux USD", categoryId: "suv", current: price(80, "usd") },
      { label: "Hilux ARS", categoryId: "suv", current: price(90000) },
    ];
    expect(cheapestManualPerCategory(cars).get("suv")?.label).toBe("Hilux ARS");
  });

  it("si todos están en USD, el USD más barato", () => {
    const cars: ManualCar[] = [
      { label: "A", categoryId: "suv", current: price(90, "usd") },
      { label: "B", categoryId: "suv", current: price(80, "usd") },
    ];
    expect(cheapestManualPerCategory(cars).get("suv")?.label).toBe("B");
  });
});

import { addDaysToKey, rentalDays, dailyFromTotal, pickPriceForTarget, isStalePrice, normalizeQuoteUrl } from "../manual";

describe("rentalDays / dailyFromTotal", () => {
  it("días entre fechas (mismo día = 1) y null si la devolución es anterior", () => {
    expect(rentalDays("2026-12-08", "2026-12-11")).toBe(3);
    expect(rentalDays("2026-12-08", "2026-12-08")).toBe(1);
    expect(rentalDays("2026-12-08", "2026-12-07")).toBeNull();
    expect(rentalDays("2026-12-30", "2027-01-02")).toBe(3);
  });
  it("total 246.333 en 3 días → 82.111", () => {
    expect(dailyFromTotal(246333, 3)).toBe(82111);
    expect(dailyFromTotal(100, 3)).toBe(33.33);
  });
  it("addDaysToKey cruza meses y años", () => {
    expect(addDaysToKey("2026-12-02", 30)).toBe("2027-01-01");
  });
});

describe("pickPriceForTarget", () => {
  const q = (pickupDate: string | null, day: number, id: string) => ({ id, pickupDate, quotedAt: new Date(Date.UTC(2026, 11, day)) });
  const opts = (targetKey: string, offsetDays: number, toleranceDays = 7) => ({ targetKey, offsetDays, toleranceDays });

  it("cada vista toma el precio de su ventana", () => {
    const prices = [q("2026-12-03", 1, "hoy"), q("2027-01-02", 1, "mas30")];
    expect(pickPriceForTarget(prices, opts("2026-12-02", 0))?.id).toBe("hoy");
    expect(pickPriceForTarget(prices, opts("2027-01-01", 30))?.id).toBe("mas30");
  });
  it("+60 sin precio cercano → null, no reutiliza el de Hoy", () => {
    expect(pickPriceForTarget([q("2026-12-03", 1, "hoy")], opts("2027-01-31", 60))).toBeNull();
  });
  it("respeta la tolerancia (5 días afuera con tolerancia 3)", () => {
    expect(pickPriceForTarget([q("2027-01-06", 1, "x")], opts("2027-01-01", 30, 3))).toBeNull();
    expect(pickPriceForTarget([q("2027-01-06", 1, "x")], opts("2027-01-01", 30, 7))?.id).toBe("x");
  });
  it("a igual distancia gana la cotización más reciente", () => {
    const prices = [q("2027-01-03", 1, "vieja"), q("2026-12-30", 2, "nueva")];
    expect(pickPriceForTarget(prices, opts("2027-01-01", 30))?.id).toBe("nueva");
  });
  it("precios sin fechas: solo Hoy, y solo si no hay uno con fechas", () => {
    const sinFecha = q(null, 1, "sinFecha");
    expect(pickPriceForTarget([sinFecha], opts("2026-12-02", 0))?.id).toBe("sinFecha");
    expect(pickPriceForTarget([sinFecha], opts("2027-01-01", 30))).toBeNull();
    expect(pickPriceForTarget([sinFecha, q("2026-12-04", 1, "conFecha")], opts("2026-12-02", 0))?.id).toBe("conFecha");
  });
});

describe("isStalePrice / normalizeQuoteUrl", () => {
  it("viejo pasado N días", () => {
    const now = new Date(Date.UTC(2026, 11, 10));
    expect(isStalePrice(new Date(Date.UTC(2026, 11, 2)), now, 7)).toBe(true);
    expect(isStalePrice(new Date(Date.UTC(2026, 11, 4)), now, 7)).toBe(false);
  });
  it("valida links http(s)", () => {
    expect(normalizeQuoteUrl("")).toBeNull();
    expect(normalizeQuoteUrl("https://www.europcar.com.ar/x?y=1")).toBe("https://www.europcar.com.ar/x?y=1");
    expect(normalizeQuoteUrl("ftp://x.com")).toEqual({ error: expect.any(String) });
    expect(normalizeQuoteUrl("no es link")).toEqual({ error: expect.any(String) });
  });
});

// v135
import { stockoutWins } from "../manual";

describe("stockoutWins", () => {
  const d = (s: string) => new Date(s);
  it("sin registro de falta de stock, nunca", () => {
    expect(stockoutWins(null, [])).toBe(false);
  });
  it("sin precios en la vista, el sin disponibilidad se muestra", () => {
    expect(stockoutWins({ quotedAt: d("2026-12-02T12:00:00Z") }, [])).toBe(true);
  });
  it("más reciente que todos los precios: gana; si hay un precio posterior, gana el precio", () => {
    const so = { quotedAt: d("2026-12-02T12:00:00Z") };
    expect(stockoutWins(so, [{ quotedAt: d("2026-11-25T12:00:00Z") }])).toBe(true);
    expect(stockoutWins(so, [{ quotedAt: d("2026-11-25T12:00:00Z") }, { quotedAt: d("2026-12-03T12:00:00Z") }])).toBe(
      false,
    );
  });
});

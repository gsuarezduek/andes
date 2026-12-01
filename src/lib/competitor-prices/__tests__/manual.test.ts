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

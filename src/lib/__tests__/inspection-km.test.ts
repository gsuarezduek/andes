import { describe, it, expect } from "vitest";
import { effectiveKm, findSuspiciousKm, latestKmCorrection } from "@/lib/inspection-km";

const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 24 * 60 * 60 * 1000);
const series = (kms: number[], everyDays = 3) => kms.map((km, i) => ({ km, date: day(i * everyDays) }));

describe("effectiveKm", () => {
  it("sin corrección devuelve el km firmado", () => {
    expect(effectiveKm({ km: 970_000 })).toBe(970_000);
    expect(effectiveKm({ km: 970_000, kmCorrections: [] })).toBe(970_000);
  });

  it("con correcciones manda la más reciente, sin importar el orden", () => {
    const kmCorrections = [
      { km: 97_100, createdAt: day(5) },
      { km: 97_000, createdAt: day(9) },
      { km: 97_200, createdAt: day(2) },
    ];
    expect(effectiveKm({ km: 970_000, kmCorrections })).toBe(97_000);
  });

  it("latestKmCorrection devuelve null sin correcciones", () => {
    expect(latestKmCorrection({ kmCorrections: [] })).toBeNull();
  });
});

describe("findSuspiciousKm", () => {
  it("una serie normal no tiene lecturas dudosas", () => {
    expect([...findSuspiciousKm(series([96_000, 96_400, 96_900, 97_500, 98_000]))]).toEqual([]);
  });

  it("un dígito de más en el medio marca solo esa lectura", () => {
    expect([...findSuspiciousKm(series([96_000, 96_400, 970_000, 97_500, 98_000]))]).toEqual([2]);
  });

  it("un dígito de menos en el medio marca solo esa lectura", () => {
    expect([...findSuspiciousKm(series([96_000, 96_400, 9_700, 97_500, 98_000]))]).toEqual([2]);
  });

  it("un salto imposible en la última lectura la marca aunque el km suba", () => {
    expect([...findSuspiciousKm(series([96_000, 96_400, 96_900, 970_000]))]).toEqual([3]);
  });

  it("la primera lectura mal cargada se marca", () => {
    expect([...findSuspiciousKm(series([9_600, 96_400, 96_900, 97_500]))]).toEqual([0]);
  });

  it("dos lecturas mal seguidas (entrega y devolución) se marcan las dos", () => {
    expect([...findSuspiciousKm(series([96_000, 96_400, 970_000, 970_300, 97_500, 98_000]))].sort()).toEqual([2, 3]);
  });

  it("tolera que el km baje unos pocos km entre lecturas", () => {
    expect([...findSuspiciousKm(series([96_000, 95_950, 96_400]))]).toEqual([]);
  });

  it("un salto grande después de mucho tiempo sin lecturas es creíble", () => {
    const points = [
      { km: 50_000, date: day(0) },
      { km: 50_500, date: day(3) },
      { km: 80_000, date: day(60) },
      { km: 80_400, date: day(63) },
    ];
    expect([...findSuspiciousKm(points)]).toEqual([]);
  });

  it("una lectura corregida por un admin nunca se marca: si choca, la dudosa es la vecina", () => {
    const points = series([96_000, 96_400, 98_700, 98_480, 99_000]).map((p, i) => ({ ...p, trusted: i === 3 }));
    expect([...findSuspiciousKm(points)]).toEqual([2]);
  });

  it("con menos de 3 lecturas no marca nada", () => {
    expect([...findSuspiciousKm(series([970_000, 97_000]))]).toEqual([]);
  });
});

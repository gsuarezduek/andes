import { describe, expect, it } from "vitest";
import { buildConditionLines } from "@/lib/condition-lines";

describe("buildConditionLines", () => {
  it("devuelve [] sin condiciones", () => {
    expect(buildConditionLines(null)).toEqual([]);
  });

  it("devuelve [] si todos los campos son null", () => {
    expect(buildConditionLines({ kmPerDay: null, extraKmRate: null, deductible: null, deductibleReduced: null })).toEqual([]);
  });

  it("arma una línea por campo cargado", () => {
    const lines = buildConditionLines({ kmPerDay: 200, extraKmRate: 150, deductible: 500000, deductibleReduced: 200000 });
    expect(lines).toEqual([
      "Km incluidos por día: 200 km.",
      "Km extra: $150 por km.",
      "Franquicia del seguro: $500000.",
      'Franquicia reducida con "mejora de seguro": $200000.',
    ]);
  });

  it("omite los campos sin cargar", () => {
    expect(buildConditionLines({ kmPerDay: 200, extraKmRate: null, deductible: null, deductibleReduced: null })).toEqual([
      "Km incluidos por día: 200 km.",
    ]);
  });

  it("con franquicia de camionetas distinta, da los dos valores y nombra los modelos", () => {
    const lines = buildConditionLines({
      kmPerDay: null,
      extraKmRate: null,
      deductible: 600000,
      deductibleReduced: 400000,
      truck: { deductible: 900000, deductibleReduced: 600000, models: ["Chevrolet Spin", "Volkswagen Amarok"] },
    });
    expect(lines).toEqual([
      "Franquicia del seguro: $600000 en autos; $900000 en camionetas (Chevrolet Spin, Volkswagen Amarok).",
      'Franquicia reducida con "mejora de seguro": $400000 en autos; $600000 en camionetas.',
    ]);
  });

  it("si la de camionetas es igual, una sola cifra", () => {
    const lines = buildConditionLines({
      kmPerDay: null,
      extraKmRate: null,
      deductible: 600000,
      deductibleReduced: null,
      truck: { deductible: 600000, deductibleReduced: null, models: ["Chevrolet Spin"] },
    });
    expect(lines).toEqual(["Franquicia del seguro: $600000."]);
  });

  it("para el bot: pack de km, hora extra, recargo con tarjeta y hotel (los mismos datos que las plantillas)", () => {
    const lines = buildConditionLines({
      kmPerDay: null,
      extraKmRate: null,
      deductible: null,
      deductibleReduced: null,
      kmPack: { car: 20000, truck: 35000 },
      extraHourPercent: 10,
      cardSurcharge: "0%",
      hotelDelivery: { car: 27500, truck: 33000 },
      airportDelivery: { car: 27500, truck: 33000 },
    });
    expect(lines).toEqual([
      "Pack de km adicional (200 km c/u, de 1 a 20 packs por alquiler): $20000 en autos; $35000 en camionetas por pack.",
      "Hora extra: 10% de la tarifa diaria por cada hora.",
      "Recargo al pagar con tarjeta en la web: 0%.",
      "Entrega o retiro en un hotel de la Ciudad de Mendoza: $27500 en autos; $33000 en camionetas por tramo.",
      "Entrega o retiro en el aeropuerto de Mendoza: $27500 en autos; $33000 en camionetas por tramo (retiro y devolución se cobran por separado).",
    ]);
  });

  it("para el bot: nombra los modelos que pagan como camioneta si la franquicia no los nombró", () => {
    const base = { kmPerDay: null, extraKmRate: null, deductibleReduced: null, kmPack: { car: 25000, truck: 35000 } };
    const models = ["Chevrolet Spin", "VW Amarok"];
    expect(
      buildConditionLines({ ...base, deductible: 600000, truck: { deductible: 600000, deductibleReduced: null, models } }),
    ).toContain("Cuentan como camioneta: Chevrolet Spin, VW Amarok.");
    const named = buildConditionLines({ ...base, deductible: 600000, truck: { deductible: 900000, deductibleReduced: null, models } });
    expect(named.filter((l) => l.includes("Chevrolet Spin"))).toHaveLength(1);
  });
});

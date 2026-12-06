import { describe, it, expect } from "vitest";
import { carAttributes, transmissionFromName } from "@/lib/sync/car-attributes";

describe("carAttributes (v156)", () => {
  it("toma la caja de la característica «Transmisión: …» y el SUV de la categoría", () => {
    expect(
      carAttributes({
        name: "Renault Stepway Automática",
        characteristics: ["Aire Acondicionado", "Transmisión: Automática"],
        categories: ["Familiar", "SUV", "Automático"],
      }),
    ).toEqual({ transmission: "automatic", isSuv: true });
    expect(
      carAttributes({ name: "Jeep Renegade", characteristics: ["Transmisión: Manual"], categories: ["Familiar", "SUV"] }),
    ).toEqual({ transmission: "manual", isSuv: true });
  });

  it("Todo Terreno no es SUV", () => {
    expect(carAttributes({ name: "Amarok", characteristics: ["Transmisión: Automática"], categories: ["Todo Terreno"] }).isSuv).toBe(false);
  });

  it("sin característica de caja, cae a la categoría o al nombre", () => {
    expect(carAttributes({ name: "Polo 1.0", characteristics: [], categories: ["Automático"] }).transmission).toBe("automatic");
    expect(carAttributes({ name: "Cronos 1.3 Automático", characteristics: [], categories: [] }).transmission).toBe("automatic");
    expect(carAttributes({ name: "Kwid", characteristics: [], categories: [] }).transmission).toBeNull();
  });

  it("plugin viejo (sin datos): no informa nada", () => {
    expect(carAttributes({ name: "Cronos Automático" })).toEqual({});
    expect(transmissionFromName("Chevrolet Spin Premier Automática")).toBe("automatic");
  });
});

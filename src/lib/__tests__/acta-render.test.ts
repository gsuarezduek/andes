import { describe, it, expect } from "vitest";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import { ActaDocument, type ActaData } from "@/lib/acta/pdf";
import { getDictionary } from "@/lib/i18n";
import { COMPANY } from "@/lib/contract";
import { defaultContractText } from "@/lib/contract-text";

/**
 * Smoke test del acta: renderiza el PDF completo (incluye el croquis SVG con
 * daños y la sección de conductores autorizados) para asegurar que las
 * primitivas de @react-pdf/renderer no rompen en runtime.
 */
describe("ActaDocument", () => {
  it("renderiza a un PDF con croquis de daños y conductores autorizados", async () => {
    const data: ActaData = {
      kind: "handover",
      dict: getDictionary("es"),
      contract: defaultContractText("es"),
      company: COMPANY,
      dateStr: "14/07/2026 10:00",
      registeredBy: "Empleado Test",
      vehicleLabel: "Toyota Etios",
      plate: "AB123CD",
      clientRows: [{ label: "Cliente", value: "Juan Pérez" }],
      authorizedDrivers: ["Juan Pérez", "María Gómez"],
      termRows: [
        { label: "Total a pagar", value: "$ 100.000" },
        { label: "Seña", value: "$ 30.000" },
        { label: "Forma de garantía", value: "Tarjeta de crédito" },
      ],
      km: 50_000,
      fuelLevel: 10,
      fuelLevels: 12,
      checklist: [
        { label: "Luces", status: "ok" },
        { label: "Frenos", status: "fail" },
      ],
      damages: [
        { view: "top", description: "Rayón puerta", posX: 0.3, posY: 0.4 },
        { view: "top", description: "Golpe paragolpes", posX: 0.6, posY: 0.85 },
      ],
      existingDamages: [{ view: "top", description: "Abolladura capot", posX: 0.5, posY: 0.15 }],
      observations: "Sin novedades.",
      signerName: "Juan Pérez",
      photoDataUris: [],
    };

    const element = createElement(ActaDocument, data) as unknown as ReactElement<DocumentProps>;
    const buf = await renderToBuffer(element);
    // %PDF header + tamaño razonable.
    expect(buf.length).toBeGreaterThan(1000);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("dibuja el croquis aunque no haya daños nuevos, si el auto ya tenía daños activos", async () => {
    // Regresión: antes, sin daños NUEVOS en esta inspección, la sección de
    // daños quedaba vacía aunque el auto ya tuviera daños activos registrados.
    const data: ActaData = {
      kind: "handover",
      dict: getDictionary("es"),
      contract: defaultContractText("es"),
      company: COMPANY,
      dateStr: "14/07/2026 10:00",
      vehicleLabel: "Toyota Etios",
      plate: "AB123CD",
      clientRows: [{ label: "Cliente", value: "Juan Pérez" }],
      termRows: [],
      km: 50_000,
      fuelLevel: 10,
      fuelLevels: 12,
      checklist: [],
      damages: [],
      existingDamages: [{ view: "top", description: "Rayón puerta", posX: 0.3, posY: 0.4 }],
      signerName: "Juan Pérez",
      photoDataUris: [],
    };

    const element = createElement(ActaDocument, data) as unknown as ReactElement<DocumentProps>;
    const buf = await renderToBuffer(element);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("renderiza fotos y el aviso de las que no entraron en el PDF", async () => {
    // 1x1 px PNG.
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
    const data: ActaData = {
      kind: "handover",
      dict: getDictionary("en"),
      contract: defaultContractText("en"),
      company: COMPANY,
      dateStr: "14/07/2026 10:00",
      vehicleLabel: "Toyota Etios",
      plate: "AB123CD",
      clientRows: [],
      termRows: [],
      km: 50_000,
      fuelLevel: 10,
      fuelLevels: 12,
      checklist: [],
      damages: [],
      existingDamages: [],
      photoDataUris: [png, png, png],
      photosOmitted: 4,
    };

    const element = createElement(ActaDocument, data) as unknown as ReactElement<DocumentProps>;
    const buf = await renderToBuffer(element);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });
});

import { describe, expect, it } from "vitest";
import {
  DEFAULT_ROOM_INVENTORY,
  cardLast4,
  isDefaultInventory,
  keysBelongToDraft,
  parseInventoryText,
  partiesText,
  roomCheckInInputSchema,
  roomInventoryItems,
  validateCheckInStep,
  type CheckInDraft,
} from "../check-in";

function draft(overrides: Partial<CheckInDraft> = {}): CheckInDraft {
  return {
    draftId: "draft-123456",
    language: "es",
    guestName: "Ana Gómez",
    guestDocNumber: "30111222",
    guestNationality: "",
    guestAddress: "",
    guestCountry: "",
    guestPhone: "",
    guestEmail: "",
    emergencyContact: "",
    documents: [{ id: "d1", status: "done", key: "uploads/draft-123456/documents/d1.jpg" }],
    inventory: [{ label: "Toallas", ok: true }],
    inventoryNotes: "",
    cardBrand: "",
    cardDigits: "",
    signerName: "Ana Gómez",
    accepted: true,
    ...overrides,
  };
}

describe("cardLast4", () => {
  it("guarda solo los últimos 4 dígitos aunque se tipee el número entero", () => {
    expect(cardLast4("4509 9535 6623 3704")).toBe("3704");
    expect(cardLast4("1234")).toBe("1234");
  });
  it("menos de 4 dígitos no es válido", () => {
    expect(cardLast4("12")).toBeNull();
    expect(cardLast4("")).toBeNull();
  });
});

describe("inventario", () => {
  it("sin configurar usa la lista por defecto", () => {
    expect(roomInventoryItems(null)).toEqual([...DEFAULT_ROOM_INVENTORY]);
    expect(roomInventoryItems([])).toEqual([...DEFAULT_ROOM_INVENTORY]);
    expect(roomInventoryItems(["Toallas", "  "])).toEqual(["Toallas"]);
  });
  it("parsea un ítem por renglón, sin viñetas, vacíos ni repetidos", () => {
    expect(parseInventoryText("- Toallas\r\n\n• Ventilador\ntoallas\n  Vajilla para 4  ")).toEqual([
      "Toallas",
      "Ventilador",
      "Vajilla para 4",
    ]);
  });
  it("reconoce la lista por defecto", () => {
    expect(isDefaultInventory([...DEFAULT_ROOM_INVENTORY])).toBe(true);
    expect(isDefaultInventory(["Toallas"])).toBe(false);
  });
});

describe("validateCheckInStep", () => {
  it("huésped: nombre, documento y foto del documento obligatorios", () => {
    expect(validateCheckInStep("Huésped", draft())).toBeNull();
    expect(validateCheckInStep("Huésped", draft({ guestDocNumber: " " }))).toMatch(/DNI/);
    expect(validateCheckInStep("Huésped", draft({ documents: [] }))).toMatch(/foto/);
    expect(validateCheckInStep("Huésped", draft({ guestEmail: "no-es-mail" }))).toMatch(/mail/);
  });
  it("inventario: todos los ítems revisados", () => {
    expect(validateCheckInStep("Inventario", draft({ inventory: [{ label: "A", ok: null }, { label: "B", ok: false }] }))).toMatch(/1 ítem/);
    expect(validateCheckInStep("Inventario", draft({ inventory: [{ label: "B", ok: false }] }))).toBeNull();
  });
  it("pago: la tarjeta es opcional, pero si se carga va con marca y 4 dígitos", () => {
    expect(validateCheckInStep("Pago", draft())).toBeNull();
    expect(validateCheckInStep("Pago", draft({ cardDigits: "12" }))).toMatch(/4 dígitos/);
    expect(validateCheckInStep("Pago", draft({ cardDigits: "1234" }))).toMatch(/marca/);
    expect(validateCheckInStep("Pago", draft({ cardDigits: "1234", cardBrand: "Visa" }))).toBeNull();
  });
  it("firma: aceptar las condiciones y aclaración", () => {
    expect(validateCheckInStep("Firma", draft({ accepted: false }))).toMatch(/aceptar/);
    expect(validateCheckInStep("Firma", draft({ signerName: "" }))).toMatch(/aclaración/);
  });
});

describe("roomCheckInInputSchema", () => {
  const base = {
    draftId: "draft-123456",
    language: "es",
    guestName: "Ana",
    guestDocNumber: "30111222",
    guestNationality: "",
    guestAddress: "",
    guestCountry: "",
    guestPhone: "",
    guestEmail: "",
    emergencyContact: "",
    documentKeys: ["uploads/draft-123456/documents/d1.jpg"],
    inventory: [{ label: "Toallas", ok: true }],
    inventoryNotes: "",
    cardBrand: "Visa",
    cardLast4: "3704",
    guarantee: null,
    contractVersionId: null,
    signatureKey: "uploads/draft-123456/signature.png",
    signerName: "Ana",
  };
  it("acepta una ficha válida y convierte vacíos en null", () => {
    const r = roomCheckInInputSchema.parse(base);
    expect(r.guestEmail).toBeNull();
    expect(r.cardLast4).toBe("3704");
  });
  it("rechaza un número de tarjeta completo", () => {
    expect(roomCheckInInputSchema.safeParse({ ...base, cardLast4: "4509953566233704" }).success).toBe(false);
  });
  it("exige al menos una foto del documento", () => {
    expect(roomCheckInInputSchema.safeParse({ ...base, documentKeys: [] }).success).toBe(false);
  });
});

describe("keysBelongToDraft", () => {
  it("solo archivos del mismo borrador", () => {
    expect(keysBelongToDraft("abc", ["uploads/abc/documents/1.jpg"])).toBe(true);
    expect(keysBelongToDraft("abc", ["uploads/otro/documents/1.jpg"])).toBe(false);
    expect(keysBelongToDraft("abc", ["uploads/abc/../otro/1.jpg"])).toBe(false);
  });
});

describe("partiesText", () => {
  it("arma el encabezado solo con la sociedad", () => {
    const text = partiesText("Entre {legalName}, CUIT {cuit}, en adelante \"{company}\", y el huésped.", {
      name: "MDZ Rent a Car",
      legalName: "DUEK RENT SAS",
      cuit: "30-71823917-2",
    });
    expect(text).toBe('Entre DUEK RENT SAS, CUIT 30-71823917-2, en adelante "MDZ RENT A CAR", y el huésped.');
  });
});

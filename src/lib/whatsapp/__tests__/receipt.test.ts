import { describe, it, expect } from "vitest";
import { compareReceipt, isAfterHours, payeeIsOwn, receiptReplyText } from "@/lib/whatsapp/attachments/receipt";
import { attachmentTurnText, parseAnalysis, receiptNoteText, type ReceiptData } from "@/lib/whatsapp/attachments/analysis";

const receipt = (extra: Partial<ReceiptData> = {}): ReceiptData => ({
  amount: 105000,
  currency: "ARS",
  date: "2026-12-10",
  time: "14:32",
  bank: "Mercado Pago",
  payerName: "Juan Pérez",
  payeeName: "MDZ Rent a Car SRL",
  payeeAccount: "mdz.rent.auto",
  operationNumber: "98765432",
  ...extra,
});
const accounts = [{ name: "Banco Galicia", reference: "CBU 0070999020000012345678 · alias mdz.rent.auto · MDZ Rent a Car SRL" }];
const expectation = { total: 350000, balance: 350000, depositPercent: 30 };
const sentAt = new Date("2026-12-10T17:40:00Z"); // 14:40 en Mendoza

describe("payeeIsOwn", () => {
  it("por alias, CBU completo, últimos dígitos o nombre", () => {
    expect(payeeIsOwn(receipt(), accounts)).toBe(true);
    expect(payeeIsOwn(receipt({ payeeName: null, payeeAccount: "0070999020000012345678" }), accounts)).toBe(true);
    expect(payeeIsOwn(receipt({ payeeName: null, payeeAccount: "***5678" }), accounts)).toBe(true);
    expect(payeeIsOwn(receipt({ payeeAccount: null, payeeName: "Mdz Rent a Car" }), accounts)).toBe(true);
  });

  it("otro destinatario no es propio; sin datos de cuentas no se puede saber", () => {
    expect(payeeIsOwn(receipt({ payeeName: "Pedro Gómez", payeeAccount: "pedro.gomez.mp" }), accounts)).toBe(false);
    expect(payeeIsOwn(receipt(), [{ name: "", reference: null }])).toBeNull();
    expect(payeeIsOwn(receipt({ payeeName: null, payeeAccount: null }), accounts)).toBeNull();
  });

  it("un CBU contra cuentas que solo tienen alias no se puede comparar (no es 'no coincide')", () => {
    const aliasOnly = [
      { name: "Santander Rio", reference: "Alias: mdz.rent.a" },
      { name: "SAS Mercado Pago", reference: "ALIAS: mdzrentacar.mp" },
      { name: "PayPal", reference: "email: mdzrentacar@gmail.com" },
    ];
    const cbu = receipt({ payeeName: "Duek Claudia Ruth", payeeAccount: "0720708488000035977818" });
    expect(payeeIsOwn(cbu, aliasOnly)).toBeNull();
    // Con el CBU cargado en todas las que reciben transferencias, sí se puede decir que no.
    const withCbu = [
      { name: "Santander Rio", reference: "CBU 0720000000000000000001 alias mdz.rent.a" },
      { name: "SAS Mercado Pago", reference: "CVU 0000003100000000000002 alias mdzrentacar.mp" },
    ];
    expect(payeeIsOwn(cbu, withCbu)).toBe(false);
    // Un nombre que no coincide tampoco alcanza para decir que no.
    expect(payeeIsOwn(receipt({ payeeName: "Pedro Gómez", payeeAccount: null }), accounts)).toBeNull();
    // Un mail no cuenta como alias.
    expect(payeeIsOwn(receipt({ payeeName: null, payeeAccount: "gmail.com" }), aliasOnly)).toBe(false);
  });

  it("comprobante a un CBU sin datos para comparar: incompleto y respuesta de 'lo veo bien'", () => {
    const aliasOnly = [{ name: "Santander Rio", reference: "Alias: mdz.rent.a" }];
    const r = receipt({ amount: 350000, payeeName: "Duek Claudia Ruth", payeeAccount: "0720708488000035977818" });
    const check = compareReceipt(r, { expectation, accounts: aliasOnly, sentAt });
    expect(check.verdict).toBe("unknown");
    expect(check.problems.join(" ")).toContain("no pude verificar el destinatario");
    expect(check.clientProblems).toEqual([]);
    expect(receiptReplyText(r, check, sentAt)).toContain("lo veo bien");
  });
});

describe("compareReceipt", () => {
  it("coincide con la seña, cuenta propia y fecha reciente", () => {
    const check = compareReceipt(receipt(), { expectation, accounts, sentAt });
    expect(check.verdict).toBe("match");
    expect(check.matches).toContain("monto = seña del 30%");
    expect(check.clientProblems).toEqual([]);
  });

  it("acepta el total o el saldo y un margen chico por redondeo", () => {
    expect(compareReceipt(receipt({ amount: 350000 }), { expectation, accounts, sentAt }).verdict).toBe("match");
    expect(compareReceipt(receipt({ amount: 105300 }), { expectation, accounts, sentAt }).verdict).toBe("match");
  });

  it("otro monto no coincide y lo dice con amabilidad", () => {
    const check = compareReceipt(receipt({ amount: 80000 }), { expectation, accounts, sentAt });
    expect(check.verdict).toBe("mismatch");
    expect(check.problems[0]).toContain("no es total");
    expect(check.clientProblems).toEqual(["el monto no coincide con lo que tenemos de tu reserva"]);
  });

  it("una fecha vieja tampoco", () => {
    const check = compareReceipt(receipt({ date: "2026-11-20" }), { expectation, accounts, sentAt });
    expect(check.verdict).toBe("mismatch");
  });

  it("sin reserva vinculada o en dólares queda sin comparar, no como error", () => {
    expect(compareReceipt(receipt(), { expectation: null, accounts, sentAt }).verdict).toBe("unknown");
    expect(compareReceipt(receipt({ currency: "USD", amount: 100 }), { expectation, accounts, sentAt }).verdict).toBe("unknown");
  });
});

describe("receiptReplyText", () => {
  const ok = compareReceipt(receipt(), { expectation, accounts, sentAt });

  it("en horario: el texto aprobado, sin confirmar el pago", () => {
    const text = receiptReplyText(receipt(), ok, sentAt);
    expect(text).toMatch(/^Recibí tu comprobante de \$\s?105\.000 del 10\/12, lo veo bien 👌 El equipo lo va a verificar y te confirma la reserva\.$/);
    expect(text).not.toMatch(/confirmad[oa]/i);
  });

  it("fuera de horario (20 a 9 h) suma que lo ven desde las 9", () => {
    const night = new Date("2026-12-11T01:30:00Z"); // 22:30 en Mendoza
    expect(isAfterHours(night)).toBe(true);
    expect(isAfterHours(sentAt)).toBe(false);
    expect(receiptReplyText(receipt(), ok, night)).toContain("a partir de las 9 h");
  });

  it("si no coincide, lo dice y lo pasa al equipo", () => {
    const bad = compareReceipt(receipt({ amount: 80000 }), { expectation, accounts, sentAt });
    const text = receiptReplyText(receipt({ amount: 80000 }), bad, sentAt);
    expect(text).toContain("el monto no coincide");
    expect(text).toContain("se lo paso al equipo");
    expect(text).not.toContain("lo veo bien");
  });
});

describe("análisis del adjunto", () => {
  it("parseAnalysis valida lo que devuelve el modelo", () => {
    const a = parseAnalysis({
      readable: true,
      kind: "payment_receipt",
      description: "Transferencia de Mercado Pago",
      receipt: { amount: "105000", currency: "ARS", date: "2026-12-10", time: "25:00", bank: "Mercado Pago" },
    });
    expect(a.receipt).toMatchObject({ amount: 105000, currency: "ARS", date: "2026-12-10", time: null, bank: "Mercado Pago" });
    expect(parseAnalysis({ kind: "selfie" })).toMatchObject({ kind: "other", receipt: null });
  });

  it("la nota interna lleva monto, banco, operación y si coincide", () => {
    const check = compareReceipt(receipt(), { expectation, accounts, sentAt });
    const note = receiptNoteText(receipt(), check);
    expect(note).toMatch(/^Comprobante: \$\s?105\.000/);
    expect(note).toContain("Mercado Pago");
    expect(note).toContain("op. 98765432");
    expect(note).toContain("coincide (monto = seña del 30%");
  });

  it("un archivo ilegible le pide al bot que lo reenvíen", () => {
    expect(attachmentTurnText("una foto", { readable: false, kind: "other", description: "muy borrosa", receipt: null })).toContain(
      "pedile que lo reenvíe",
    );
    expect(attachmentTurnText("un PDF", { readable: false, kind: "other", description: "", receipt: null, skipped: "too_large" })).toContain(
      "demasiado grande",
    );
  });
});

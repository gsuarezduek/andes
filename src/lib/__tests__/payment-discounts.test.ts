import { describe, it, expect } from "vitest";
import { botPaymentDiscounts, pickCashDiscountAccount, transferDiscount, webPaymentDiscounts } from "@/lib/payment-discounts";

describe("descuentos por forma de pago (v156)", () => {
  const web = webPaymentDiscounts([
    { name: "Transferencia Argentina", value: -5, unit: "percent" },
    { name: "Cripto", value: -5, unit: "percent" },
    { name: "Tarjeta", value: 8, unit: "percent" },
    { name: "Promo fija", value: -1000, unit: "fixed" },
  ]);

  it("agrupa los descuentos porcentuales de la web y deja afuera recargos y montos fijos", () => {
    expect(web).toEqual([{ methods: ["Transferencia Argentina", "Cripto"], percent: 5 }]);
    expect(transferDiscount(web)?.percent).toBe(5);
    expect(transferDiscount([])).toBeNull();
  });

  it("para el bot, el efectivo va aparte y aclara que no está en los precios", () => {
    const list = botPaymentDiscounts(web, { name: "Efectivo", percent: 10 });
    expect(list.map((d) => [d.paymentMethods, d.percent])).toEqual([
      ["Transferencia Argentina o Cripto", 5],
      ["Efectivo", 10],
    ]);
    expect(list[1].appliesTo).toContain("saldo");
  });
});

describe("cuenta del descuento en efectivo (v296)", () => {
  const bbva = { name: "BBVA SAS", isCash: false };

  it("es la marcada como billetera, aunque haya bancos con descuento antes", () => {
    expect(pickCashDiscountAccount([bbva, { name: "Caja chica", isCash: true }])?.name).toBe("Caja chica");
    expect(
      pickCashDiscountAccount([bbva, { name: "Caja chica", isCash: true }, { name: "Efectivo", isCash: true }])?.name,
    ).toBe("Efectivo");
  });

  it("sin ninguna marcada, la que se llama Efectivo", () => {
    expect(pickCashDiscountAccount([bbva, { name: "Efectivo", isCash: false }])?.name).toBe("Efectivo");
  });

  it("un banco con descuento nunca se toma como efectivo", () => {
    expect(pickCashDiscountAccount([bbva])).toBeNull();
    expect(pickCashDiscountAccount([])).toBeNull();
  });
});

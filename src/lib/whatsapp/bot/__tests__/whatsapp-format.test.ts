import { describe, it, expect } from "vitest";
import { toWhatsAppFormat } from "@/lib/whatsapp/bot/whatsapp-format";

describe("toWhatsAppFormat", () => {
  it("pasa la negrita de Markdown a la de WhatsApp", () => {
    expect(toWhatsAppFormat("El **Cronos** sale **$ 80.000 por día**.")).toBe("El *Cronos* sale *$ 80.000 por día*.");
  });

  it("saca los numerales de los títulos y deja el texto", () => {
    expect(toWhatsAppFormat("## Opciones\n- Cronos\n### Precio total ###\n$ 1")).toBe("Opciones\n- Cronos\nPrecio total\n$ 1");
  });

  it("no toca un numeral que no es título ni la negrita de WhatsApp", () => {
    const text = "Reserva #2883 lista. *Gracias*\n#sinespacio";
    expect(toWhatsAppFormat(text)).toBe(text);
  });

  it("no toca asteriscos sueltos", () => {
    expect(toWhatsAppFormat("2 ** 3 y ** suelto")).toBe("2 ** 3 y ** suelto");
  });
});

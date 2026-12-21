import { describe, expect, it } from "vitest";
import {
  bookingLookupCommand,
  filterCommands,
  getCommands,
  normalizeSearch,
  orderLookupRentals,
  parseBookingNumber,
  chatLookupCommand,
  paletteLookupKey,
  parsePaletteLookup,
} from "@/lib/command-palette";

describe("getCommands", () => {
  it("el empleado no ve destinos de admin", () => {
    const hrefs = getCommands(false).map((c) => c.href);
    expect(hrefs).toContain("/rentals");
    expect(hrefs).not.toContain("/reports");
    expect(hrefs).not.toContain("/settings");
    expect(hrefs).not.toContain("/users");
  });

  it("el admin ve todo", () => {
    const hrefs = getCommands(true).map((c) => c.href);
    expect(hrefs).toContain("/reports");
    expect(hrefs).toContain("/settings/cloud/cleanup");
  });

  it("no hay ids ni rutas repetidas", () => {
    const all = getCommands(true);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    expect(new Set(all.map((c) => c.href)).size).toBe(all.length);
  });
});

describe("normalizeSearch", () => {
  it("saca tildes y pasa a minúsculas", () => {
    expect(normalizeSearch("  Vehículos ")).toBe("vehiculos");
  });
});

describe("filterCommands", () => {
  const admin = getCommands(true);

  it("sin consulta devuelve el catálogo completo, en su orden", () => {
    expect(filterCommands(admin, "")).toEqual(admin);
    expect(filterCommands(admin, "   ")).toEqual(admin);
  });

  it("ignora tildes y mayúsculas", () => {
    expect(filterCommands(admin, "vehiculos")[0].href).toBe("/vehicles");
    expect(filterCommands(admin, "CONFIGURACION")[0].href).toBe("/settings");
  });

  it("encuentra por sinónimo", () => {
    expect(filterCommands(admin, "plata")[0].href).toBe("/caja");
    expect(filterCommands(admin, "chakra")[0].href).toBe("/settings/whatsapp");
  });

  it("el título pesa más que un sinónimo", () => {
    // "whatsapp" es título de la sección y también aparece en Configuración.
    const results = filterCommands(admin, "whatsapp");
    expect(results[0].href).toBe("/whatsapp");
    expect(results.map((c) => c.href)).toContain("/settings/whatsapp/bot");
  });

  it("exige todos los términos", () => {
    const results = filterCommands(admin, "bot whatsapp");
    expect(results.map((c) => c.href)).toEqual(["/settings/whatsapp/bot"]);
  });

  it("sin coincidencias devuelve vacío", () => {
    expect(filterCommands(admin, "zzzz")).toEqual([]);
  });

  it("un empleado no encuentra lo de admin ni por sinónimo", () => {
    expect(filterCommands(getCommands(false), "reportes")).toEqual([]);
  });
});

describe("parseBookingNumber", () => {
  it("reconoce el número solo o con prefijo", () => {
    expect(parseBookingNumber("1234")).toBe(1234);
    expect(parseBookingNumber(" #1234 ")).toBe(1234);
    expect(parseBookingNumber("Reserva 1234")).toBe(1234);
    expect(parseBookingNumber("orden #1234")).toBe(1234);
    expect(parseBookingNumber("N° 1234")).toBe(1234);
    expect(parseBookingNumber("nro. 1234")).toBe(1234);
  });

  it("ignora lo que no es un número de reserva", () => {
    expect(parseBookingNumber("")).toBeNull();
    expect(parseBookingNumber("caja")).toBeNull();
    expect(parseBookingNumber("10%")).toBeNull();
    expect(parseBookingNumber("0")).toBeNull();
    expect(parseBookingNumber("9999999999")).toBeNull();
    expect(parseBookingNumber("reserva")).toBeNull();
  });
});

describe("bookingLookupCommand", () => {
  it("lleva a la reserva", () => {
    const cmd = bookingLookupCommand({ id: "abc", number: 42, clientName: "Ana", detail: "Gol · PAT123" });
    expect(cmd.href).toBe("/rentals/abc");
    expect(cmd.label).toBe("Reserva #42 · Ana");
    expect(cmd.group).toBe("Reserva");
    expect(bookingLookupCommand({ id: "x", number: null, clientName: "Ana", detail: "" }).label).toBe("Reserva · Ana");
  });
});

describe("parsePaletteLookup", () => {
  it("un N° corto busca solo la reserva", () => {
    expect(parsePaletteLookup("#1234")).toEqual({ number: 1234, phone: null, clientTerms: null });
    expect(parsePaletteLookup("1234")).toEqual({ number: 1234, phone: null, clientTerms: null });
  });

  it("solo dígitos largos busca reserva y teléfono", () => {
    expect(parsePaletteLookup("2615551")).toEqual({
      number: 2615551,
      phone: { digits: "2615551", suffix: null },
      clientTerms: null,
    });
  });

  it("un teléfono con formato busca solo chats", () => {
    expect(parsePaletteLookup("+54 9 261 555-1234")).toEqual({
      number: null,
      phone: { digits: "5492615551234", suffix: "5551234" },
      clientTerms: null,
    });
    // Más grande que un N° de orden posible: solo teléfono.
    expect(parsePaletteLookup("2615551234")?.number).toBeNull();
    expect(parsePaletteLookup("0261 15 555 1234")?.phone?.suffix).toBe("5551234");
  });

  it("un texto busca por cliente, sin tildes y por palabra", () => {
    expect(parsePaletteLookup("  Pérez  Juan ")).toEqual({ number: null, phone: null, clientTerms: ["perez", "juan"] });
  });

  it("no consulta al servidor con poco", () => {
    expect(parsePaletteLookup("ju")).toBeNull();
    expect(parsePaletteLookup("a b")).toBeNull();
    expect(parsePaletteLookup("")).toBeNull();
    // Forma de teléfono sin dígitos suficientes ni N° válido: tampoco es un nombre.
    expect(parsePaletteLookup("261-55")).toBeNull();
  });

  it("la clave distingue cada búsqueda", () => {
    const keys = ["1234", "2615551", "+54 261 555", "ana gil"].map((q) => paletteLookupKey(parsePaletteLookup(q)!));
    expect(new Set(keys).size).toBe(4);
  });
});

describe("chatLookupCommand", () => {
  it("lleva al chat, con el nombre si se sabe", () => {
    const cmd = chatLookupCommand({ id: "c1", name: "Ana", phone: "+5492615551234", detail: "Nuevo" });
    expect(cmd.href).toBe("/whatsapp/c1");
    expect(cmd.label).toBe("Ana · +5492615551234");
    expect(cmd.group).toBe("WhatsApp");
    expect(chatLookupCommand({ id: "c2", name: null, phone: "+549261", detail: "" }).label).toBe("+549261");
  });
});

describe("orderLookupRentals", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  const r = (id: string, status: string, start: string, end: string) => ({
    id,
    status,
    startAt: new Date(start),
    endAt: new Date(end),
  });

  it("en curso, después próximas (la más cercana primero), al final pasadas y canceladas", () => {
    const ordered = orderLookupRentals(
      [
        r("past-old", "finished", "2025-01-01", "2025-01-05"),
        r("far", "reserved", "2027-03-01", "2027-03-05"),
        r("cancelled", "cancelled", "2027-01-01", "2027-01-05"),
        r("active", "active", "2026-12-18", "2026-12-25"),
        r("soon", "reserved", "2026-12-23", "2026-12-26"),
        r("past-new", "finished", "2026-11-01", "2026-11-05"),
      ],
      now,
    );
    expect(ordered.map((x) => x.id)).toEqual(["active", "soon", "far", "cancelled", "past-new", "past-old"]);
  });
});

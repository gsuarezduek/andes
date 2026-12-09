import { describe, expect, it } from "vitest";
import { exampleQuery, keywords, selectRelevantExamples } from "@/lib/whatsapp/bot/example-selection";

const ex = (question: string, answer = "Respuesta.") => ({ question, answer });

const EXAMPLES = [
  ex("¿Hacen descuentos?", "Sí, por transferencia hay un 5 %."),
  ex("¿Cuánto cobran las horas extra?", "Cada hora extra de demora se cobra aparte."),
  ex("¿Puedo cruzar a Chile?", "Sí, con permiso y seguro aparte."),
  ex("¿Cómo hago una reserva?", "Te paso el link para reservar."),
  ex("¿Tienen silla para bebé?", "Sí, la butaca se pide al reservar."),
  ex("¿Entregan en el aeropuerto?", "Sí, con costo de traslado."),
  ex("¿Qué necesito para alquilar?", "Licencia, DNI y tarjeta."),
  ex("¿Hay kilometraje libre?", "Sí, km libres."),
  ex("Quiero cancelar mi reserva", "Te paso con alguien del equipo."),
];

describe("keywords", () => {
  it("saca tildes, mayúsculas y palabras vacías y usa una raíz simple", () => {
    expect([...keywords("¿Cuánto cuestan las RESERVAS?")]).toEqual(["cuanto", "cuesta", "reserv"]);
    expect(keywords("reservar").has("reserv")).toBe(true);
    expect(keywords("horas").has("hora")).toBe(true);
  });
});

describe("selectRelevantExamples", () => {
  it("con pocos ejemplos van todos", () => {
    expect(selectRelevantExamples(EXAMPLES.slice(0, 4), "hola", 6)).toHaveLength(4);
  });

  it("elige los que comparten palabras con el mensaje", () => {
    const picked = selectRelevantExamples(EXAMPLES, "Hola, ¿cuánto sale cada hora extra si lo devuelvo tarde?", 1);
    expect(picked.map((e) => e.question)).toEqual(["¿Cuánto cobran las horas extra?"]);
  });

  it("una pregunta de reserva trae los ejemplos de reserva", () => {
    const picked = selectRelevantExamples(EXAMPLES, "Quisiera reservar un auto", 3).map((e) => e.question);
    expect(picked).toContain("¿Cómo hago una reserva?");
    expect(picked).toContain("Quiero cancelar mi reserva");
  });

  it("siempre devuelve el máximo, en el orden cargado, aunque nada se parezca", () => {
    const picked = selectRelevantExamples(EXAMPLES, "zzz", 3);
    expect(picked.map((e) => e.question)).toEqual(EXAMPLES.slice(0, 3).map((e) => e.question));
  });

  it("mantiene el orden en que están cargados", () => {
    const picked = selectRelevantExamples(EXAMPLES, "aeropuerto descuentos", 2).map((e) => e.question);
    expect(picked).toEqual(["¿Hacen descuentos?", "¿Entregan en el aeropuerto?"]);
  });
});

describe("exampleQuery", () => {
  it("usa los dos últimos mensajes del cliente", () => {
    const q = exampleQuery([
      { role: "user", content: "a" },
      { role: "assistant", content: "b" },
      { role: "user", content: "c" },
      { role: "assistant", content: "d" },
      { role: "user", content: "e" },
    ]);
    expect(q).toBe("c\ne");
  });
});

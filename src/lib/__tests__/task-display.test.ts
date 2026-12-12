import { describe, it, expect } from "vitest";
import {
  comparePendingTasks,
  firstName,
  groupTasksByKey,
  matchesTaskFilters,
  longDueLabel,
  nextDayKey,
  personInitials,
  personTone,
  relativeDueLabel,
  type TaskBoardFilters,
} from "@/lib/task-display";
import { mendozaWallTimeToUtc } from "@/lib/datetime";

// "Ahora": jueves 17/12/2026 23:30 en Mendoza (ya es 18/12 en UTC).
const now = new Date("2026-12-18T02:30:00.000Z");
const day = (key: string) => mendozaWallTimeToUtc(`${key}T00:00`);

describe("relativeDueLabel", () => {
  it("usa el día de Mendoza, no el de UTC", () => {
    expect(relativeDueLabel(day("2026-12-17"), null, now)).toBe("Hoy");
    expect(relativeDueLabel(day("2026-12-18"), null, now)).toBe("Mañana");
  });

  it("habla en pasado para las vencidas", () => {
    expect(relativeDueLabel(day("2026-12-16"), null, now)).toBe("Ayer");
    expect(relativeDueLabel(day("2026-12-14"), null, now)).toBe("Hace 3 días");
  });

  it("cuenta los días de la próxima semana y después muestra la fecha", () => {
    expect(relativeDueLabel(day("2026-12-21"), null, now)).toBe("En 4 días");
    expect(relativeDueLabel(day("2026-12-24"), null, now)).toBe("24 dic");
  });

  it("agrega el año si no es el actual", () => {
    expect(relativeDueLabel(day("2027-01-15"), null, now)).toBe("15 ene 2027");
  });

  it("suma la hora de una tarea con agenda", () => {
    expect(relativeDueLabel(day("2026-12-17"), "15:00", now)).toBe("Hoy 15:00");
  });
});

describe("longDueLabel", () => {
  it("arma la fecha completa en Mendoza, con el año solo si no es el actual", () => {
    expect(longDueLabel(day("2026-12-17"), now)).toBe("Jueves 17 de diciembre");
    expect(longDueLabel(day("2027-01-15"), now)).toBe("Viernes 15 de enero de 2027");
  });
});

describe("nextDayKey", () => {
  it("cruza fin de mes y de año", () => {
    expect(nextDayKey("2026-12-31")).toBe("2027-01-01");
    expect(nextDayKey("2026-02-28")).toBe("2026-03-01");
  });
});

describe("personInitials / firstName / personTone", () => {
  it("toma la primera y la última palabra", () => {
    expect(personInitials("Ana María López")).toBe("AL");
    expect(personInitials("ana")).toBe("A");
    expect(personInitials("  ")).toBe("?");
    expect(firstName("Ana María López")).toBe("Ana");
  });

  it("da siempre el mismo color a la misma persona y nunca rojo/ámbar", () => {
    expect(personTone("user-1")).toBe(personTone("user-1"));
    for (const id of ["a", "b", "c", "d", "e", "f", "cm123", "xyz"]) {
      expect(["red", "amber"]).not.toContain(personTone(id));
    }
  });
});

const row = (
  over: Partial<{ assignedToId: string | null; assignedToName: string | null; vehicleId: string | null; priority: string }>,
  flags: { overdue?: boolean; dueToday?: boolean } = {},
) => ({
  overdue: flags.overdue ?? false,
  dueToday: flags.dueToday ?? false,
  task: { assignedToId: null, assignedToName: null, vehicleId: null, priority: "normal", ...over },
});

describe("groupTasksByKey", () => {
  it("agrupa por persona en orden alfabético con 'Sin asignar' al final", () => {
    const rows = [
      row({}),
      row({ assignedToId: "u2", assignedToName: "Juan" }),
      row({ assignedToId: "u1", assignedToName: "Ana" }),
      row({ assignedToId: "u2", assignedToName: "Juan" }),
    ];
    const groups = groupTasksByKey(rows, "person", () => "");
    expect(groups.map((g) => [g.label, g.tasks.length])).toEqual([
      ["Ana", 1],
      ["Juan", 2],
      ["Sin asignar", 1],
    ]);
  });

  it("agrupa por vehículo con la etiqueta que se le pasa", () => {
    const rows = [row({ vehicleId: "v1" }), row({}), row({ vehicleId: "v1" })];
    const groups = groupTasksByKey(rows, "vehicle", (id) => `Auto ${id}`);
    expect(groups.map((g) => [g.label, g.tasks.length])).toEqual([
      ["Auto v1", 2],
      ["Sin vehículo", 1],
    ]);
  });
});

describe("matchesTaskFilters", () => {
  const none: TaskBoardFilters = { person: "", vehicle: "", highOnly: false, bucket: null };

  it("sin filtros deja pasar todo", () => {
    expect(matchesTaskFilters(row({}), none)).toBe(true);
  });

  it("filtra por persona, sin asignar, vehículo y prioridad", () => {
    const r = row({ assignedToId: "u1", vehicleId: "v1", priority: "high" });
    expect(matchesTaskFilters(r, { ...none, person: "u1" })).toBe(true);
    expect(matchesTaskFilters(r, { ...none, person: "u2" })).toBe(false);
    expect(matchesTaskFilters(r, { ...none, person: "none" })).toBe(false);
    expect(matchesTaskFilters(row({}), { ...none, person: "none" })).toBe(true);
    expect(matchesTaskFilters(r, { ...none, vehicle: "v2" })).toBe(false);
    expect(matchesTaskFilters(row({}), { ...none, highOnly: true })).toBe(false);
  });

  it("filtra por urgencia", () => {
    expect(matchesTaskFilters(row({}, { overdue: true }), { ...none, bucket: "overdue" })).toBe(true);
    expect(matchesTaskFilters(row({}, { dueToday: true }), { ...none, bucket: "overdue" })).toBe(false);
    expect(matchesTaskFilters(row({}, { dueToday: true }), { ...none, bucket: "today" })).toBe(true);
  });
});

describe("comparePendingTasks", () => {
  it("ordena por fecha, las sin fecha al final, y después por alta", () => {
    const a = { dueDate: day("2026-12-20"), createdAt: new Date(3) };
    const b = { dueDate: day("2026-12-18"), createdAt: new Date(2) };
    const c = { dueDate: null, createdAt: new Date(1) };
    const d = { dueDate: day("2026-12-18"), createdAt: new Date(1) };
    expect([a, b, c, d].sort(comparePendingTasks)).toEqual([d, b, a, c]);
  });
});

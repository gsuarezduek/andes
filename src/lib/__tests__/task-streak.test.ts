import { describe, it, expect } from "vitest";
import type { TaskStatus } from "@prisma/client";
import {
  addDaysKey,
  computeStreak,
  daysBetween,
  overdueAtClose,
  streakHint,
  todayLoad,
  type StreakTask,
} from "@/lib/task-streak";
import { mendozaWallTimeToUtc } from "@/lib/datetime";

const at = (wall: string) => mendozaWallTimeToUtc(wall);
const day = (key: string) => at(`${key}T00:00`);

function task(p: {
  due: string | null;
  created?: string;
  completed?: string | null;
  status?: TaskStatus;
  to?: string | null;
}): StreakTask {
  return {
    dueDate: p.due ? day(p.due) : null,
    createdAt: at(p.created ?? "2026-12-01T09:00"),
    completedAt: p.completed ? at(p.completed) : null,
    status: p.status ?? (p.completed ? "done" : "pending"),
    assignedToId: p.to === undefined ? "ana" : p.to,
  };
}

describe("addDaysKey / daysBetween", () => {
  it("cruza meses y años", () => {
    expect(addDaysKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysKey("2027-03-01", -1)).toBe("2027-02-28");
    expect(daysBetween("2026-12-30", "2027-01-01")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(daysBetween("2026-12-02", "2026-12-01")).toEqual([]);
  });
});

describe("overdueAtClose", () => {
  it("cuenta lo abierto a la medianoche con fecha de ese día o anterior", () => {
    const tasks = [
      task({ due: "2026-12-10" }), // sigue abierta
      task({ due: "2026-12-10", completed: "2026-12-10T23:50" }), // terminada a tiempo
      task({ due: "2026-12-10", completed: "2026-12-11T00:05" }), // terminada pasada la medianoche
      task({ due: "2026-12-09", status: "blocked", to: "beto" }), // bloqueada también cuenta
      task({ due: "2026-12-11" }), // vence después
      task({ due: null }), // sin fecha
      task({ due: "2026-12-10", to: null }), // sin asignar: solo equipo
    ];
    const r = overdueAtClose(tasks, "2026-12-10");
    expect(r.team).toBe(4);
    expect(r.byUser.get("ana")).toBe(2);
    expect(r.byUser.get("beto")).toBe(1);
  });

  it("una tarea creada después con fecha vieja no ensucia días pasados", () => {
    const r = overdueAtClose([task({ due: "2026-12-05", created: "2026-12-12T10:00" })], "2026-12-10");
    expect(r.team).toBe(0);
  });

  it("una terminada sin completedAt (datos viejos) no cuenta", () => {
    expect(overdueAtClose([task({ due: "2026-12-05", status: "done" })], "2026-12-10").team).toBe(0);
  });
});

describe("todayLoad", () => {
  it("separa vencidas de las de hoy, por persona y equipo", () => {
    const r = todayLoad(
      [task({ due: "2026-12-18" }), task({ due: "2026-12-20" }), task({ due: "2026-12-20", to: null }), task({ due: "2026-12-21" })],
      "2026-12-20",
    );
    expect(r.team).toEqual({ overdue: 1, dueToday: 2 });
    expect(r.byUser.get("ana")).toEqual({ overdue: 1, dueToday: 1 });
  });
});

describe("computeStreak", () => {
  const clean = (d: string) => ({ day: d, clean: true });
  const dirty = (d: string) => ({ day: d, clean: false });
  const free = { overdue: 0, dueToday: 0 };

  it("hoy suma si no queda nada (como Duolingo)", () => {
    const v = computeStreak([dirty("2026-12-16"), clean("2026-12-17"), clean("2026-12-18"), clean("2026-12-19")], "2026-12-19", free);
    expect(v).toMatchObject({ current: 4, best: 4, state: "safe" });
  });

  it("si queda algo para hoy, la racha espera", () => {
    const v = computeStreak([clean("2026-12-18"), clean("2026-12-19")], "2026-12-19", { overdue: 0, dueToday: 2 });
    expect(v).toMatchObject({ current: 2, state: "pending", dueToday: 2 });
  });

  it("ayer sucio corta la racha y guarda el récord", () => {
    const v = computeStreak(
      [clean("2026-12-15"), clean("2026-12-16"), clean("2026-12-17"), dirty("2026-12-18"), dirty("2026-12-19")],
      "2026-12-19",
      { overdue: 1, dueToday: 0 },
    );
    expect(v).toMatchObject({ current: 0, best: 3, state: "pending" });
  });

  it("un día que falta en la historia corta la racha", () => {
    const v = computeStreak([clean("2026-12-10"), clean("2026-12-11"), clean("2026-12-18"), clean("2026-12-19")], "2026-12-19", free);
    expect(v.current).toBe(3);
    expect(v.best).toBe(3);
  });

  it("si la historia no llega hasta ayer, arranca de cero", () => {
    expect(computeStreak([clean("2026-12-10")], "2026-12-19", free).current).toBe(1);
    expect(computeStreak([], "2026-12-19", free).current).toBe(1);
  });
});

describe("streakHint", () => {
  const base = { current: 3, best: 5, state: "pending" as const, overdue: 0, dueToday: 0 };
  it("arma la frase", () => {
    expect(streakHint({ ...base, state: "safe" })).toBe("Hoy ya suma");
    expect(streakHint({ ...base, dueToday: 1 })).toBe("Queda 1 de hoy para sumar el día");
    expect(streakHint({ ...base, current: 0, overdue: 2, dueToday: 1 })).toBe("Quedan 2 vencidas y 1 de hoy para arrancar la racha");
  });
});

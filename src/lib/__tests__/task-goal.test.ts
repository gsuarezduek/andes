import { describe, it, expect } from "vitest";
import {
  buildTeamGoal,
  dedupeDoneTasks,
  finishedOnTime,
  paceLabel,
  previousMonthCutoff,
  type DoneTaskFact,
  type TeamGoalInput,
} from "@/lib/task-goal";
import { mendozaWallTimeToUtc } from "@/lib/datetime";

const at = (wall: string) => mendozaWallTimeToUtc(wall);
const day = (key: string) => at(`${key}T00:00`);
const fact = (completed: string, due: string | null = null, alertKey: string | null = null): DoneTaskFact => ({
  completedAt: at(completed),
  dueDate: due ? day(due) : null,
  alertKey,
});

const base: TeamGoalInput = {
  monthLabel: "Diciembre",
  previousMonthLabel: "noviembre",
  doneThisMonth: [],
  donePreviousMonth: [],
  previousMonthCutoff: at("2026-11-19T12:00"),
  open: 0,
  overdue: 0,
};

describe("finishedOnTime", () => {
  it("vale el día de Mendoza: terminarla a las 23:30 de su día es a tiempo", () => {
    expect(finishedOnTime(fact("2026-12-10T23:30", "2026-12-10"))).toBe(true);
    expect(finishedOnTime(fact("2026-12-11T00:10", "2026-12-10"))).toBe(false);
    expect(finishedOnTime(fact("2026-12-08T09:00", "2026-12-10"))).toBe(true);
  });

  it("sin fecha no aplica", () => {
    expect(finishedOnTime(fact("2026-12-10T10:00"))).toBeNull();
  });
});

describe("dedupeDoneTasks", () => {
  it("cuenta una vez las copias de un mismo aviso y todas las tareas comunes", () => {
    const tasks = [
      fact("2026-12-01T10:00", null, "check:1"),
      fact("2026-12-01T10:00", null, "check:1"),
      fact("2026-12-01T10:00", null, "check:2"),
      fact("2026-12-02T10:00"),
      fact("2026-12-02T10:00"),
    ];
    expect(dedupeDoneTasks(tasks)).toHaveLength(4);
  });
});

describe("buildTeamGoal", () => {
  it("sin nada el mes anterior no hay meta", () => {
    const goal = buildTeamGoal({ ...base, doneThisMonth: [fact("2026-12-02T10:00")] });
    expect(goal.done).toBe(1);
    expect(goal.goal).toBeNull();
    expect(goal.paceDelta).toBeNull();
    expect(goal.progressPct).toBe(0);
  });

  it("la meta es lo del mes anterior y el ritmo compara contra el mismo punto", () => {
    const goal = buildTeamGoal({
      ...base,
      donePreviousMonth: [
        fact("2026-11-03T10:00"),
        fact("2026-11-10T10:00"),
        fact("2026-11-25T10:00"),
        fact("2026-11-28T10:00"),
      ],
      doneThisMonth: [fact("2026-12-02T10:00"), fact("2026-12-05T10:00", "2026-12-04"), fact("2026-12-06T10:00", "2026-12-06")],
    });
    expect(goal.goal).toBe(4);
    expect(goal.done).toBe(3);
    expect(goal.remaining).toBe(1);
    expect(goal.progressPct).toBe(75);
    // A esta altura de noviembre (19/11 12:00) iban 2.
    expect(goal.paceDelta).toBe(1);
    // De las 2 con fecha, 1 a tiempo.
    expect(goal.onTimePct).toBe(50);
    expect(goal.onTimeBase).toBe(2);
  });

  it("pasada la meta la barra queda en 100 y no faltan", () => {
    const goal = buildTeamGoal({
      ...base,
      donePreviousMonth: [fact("2026-11-03T10:00")],
      doneThisMonth: [fact("2026-12-02T10:00"), fact("2026-12-03T10:00")],
    });
    expect(goal.progressPct).toBe(100);
    expect(goal.remaining).toBe(0);
  });

  it("sin tareas con fecha no hay % a tiempo", () => {
    expect(buildTeamGoal({ ...base, doneThisMonth: [fact("2026-12-02T10:00")] }).onTimePct).toBeNull();
  });
});

describe("previousMonthCutoff", () => {
  it("suma el tiempo transcurrido al principio del mes anterior", () => {
    const cutoff = previousMonthCutoff(at("2026-12-19T12:00"), day("2026-12-01"), day("2026-11-01"), day("2026-12-01"));
    expect(cutoff.getTime()).toBe(at("2026-11-19T12:00").getTime());
  });

  it("un 31 contra un mes de 30 días compara contra el mes entero", () => {
    const cutoff = previousMonthCutoff(at("2026-12-31T12:00"), day("2026-12-01"), day("2026-11-01"), day("2026-12-01"));
    expect(cutoff.getTime()).toBe(day("2026-12-01").getTime());
  });
});

describe("paceLabel", () => {
  it("arma la frase según el signo", () => {
    expect(paceLabel(3, "noviembre")).toBe("3 tareas arriba del ritmo de noviembre");
    expect(paceLabel(-1, "noviembre")).toBe("1 tarea abajo del ritmo de noviembre");
    expect(paceLabel(0, "noviembre")).toBe("Al mismo ritmo que noviembre");
  });
});

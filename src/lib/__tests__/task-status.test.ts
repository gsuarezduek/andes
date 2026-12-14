import { describe, it, expect } from "vitest";
import {
  commentNoticeRecipients,
  isOpenTaskStatus,
  OPEN_TASK_STATUSES,
  statusChangeLine,
  TASK_COMMENT_MAX,
  validateStatusChange,
} from "@/lib/task-status";

describe("isOpenTaskStatus", () => {
  it("pendiente, en proceso y bloqueada son abiertas; terminada no", () => {
    expect(OPEN_TASK_STATUSES.every(isOpenTaskStatus)).toBe(true);
    expect(isOpenTaskStatus("done")).toBe(false);
    expect(isOpenTaskStatus("cualquiera")).toBe(false);
  });
});

describe("validateStatusChange", () => {
  it("acepta pasar a en proceso sin texto", () => {
    expect(validateStatusChange("pending", "in_progress", "")).toEqual({ ok: true, to: "in_progress", reason: null });
  });
  it("bloqueada exige motivo", () => {
    expect(validateStatusChange("in_progress", "blocked", "   ")).toEqual({ ok: false, error: "Contá por qué está bloqueada." });
    expect(validateStatusChange("in_progress", "blocked", "  Falta el repuesto ")).toEqual({
      ok: true,
      to: "blocked",
      reason: "Falta el repuesto",
    });
  });
  it("una terminada no se reabre desde el menú", () => {
    expect(validateStatusChange("done", "pending", "").ok).toBe(false);
  });
  it("terminar no va por acá", () => {
    expect(validateStatusChange("pending", "done", "").ok).toBe(false);
  });
  it("rechaza el mismo estado y un texto demasiado largo", () => {
    expect(validateStatusChange("blocked", "blocked", "x").ok).toBe(false);
    expect(validateStatusChange("pending", "blocked", "x".repeat(TASK_COMMENT_MAX + 1)).ok).toBe(false);
  });
});

describe("statusChangeLine", () => {
  it("describe cada cambio", () => {
    expect(statusChangeLine("pending", "in_progress")).toBe("la pasó a en proceso");
    expect(statusChangeLine("in_progress", "blocked")).toBe("la marcó bloqueada");
    expect(statusChangeLine("blocked", "pending")).toBe("la volvió a pendiente");
    expect(statusChangeLine("blocked", "done")).toBe("la marcó terminada");
  });
});

describe("commentNoticeRecipients", () => {
  it("avisa al creador y al asignado, sin repetir y sin quien escribió", () => {
    expect(commentNoticeRecipients({ createdById: "a", assignedToId: "b" }, "c")).toEqual(["a", "b"]);
    expect(commentNoticeRecipients({ createdById: "a", assignedToId: "a" }, "c")).toEqual(["a"]);
    expect(commentNoticeRecipients({ createdById: "a", assignedToId: "b" }, "a")).toEqual(["b"]);
    expect(commentNoticeRecipients({ createdById: null, assignedToId: null }, "a")).toEqual([]);
  });
});

import { describe, it, expect } from "vitest";
import {
  withTimeout,
  TimeoutError,
  attemptWithRetries,
  competitorCheckResult,
  isStaleRun,
  STALE_RUN_MS,
} from "../run-control";

const noSleep = async () => {};

describe("withTimeout", () => {
  it("devuelve el valor si llega a tiempo", async () => {
    await expect(withTimeout(Promise.resolve(7), 50)).resolves.toBe(7);
  });
  it("rechaza con TimeoutError si no responde", async () => {
    await expect(withTimeout(new Promise(() => {}), 10)).rejects.toBeInstanceOf(TimeoutError);
  });
});

describe("attemptWithRetries", () => {
  it("encuentra al primer intento", async () => {
    const r = await attemptWithRetries(async () => ({ status: "found" as const, value: [1] }), {
      timeoutMs: 50, retries: 2, backoffMs: 0, sleep: noSleep,
    });
    expect(r).toEqual({ kind: "found", value: [1], attempts: 1 });
  });

  it("reintenta después de un error y encuentra", async () => {
    let n = 0;
    const r = await attemptWithRetries(
      async () => {
        n++;
        if (n === 1) throw new Error("ECONNRESET");
        return { status: "found" as const, value: "ok" };
      },
      { timeoutMs: 50, retries: 1, backoffMs: 0, sleep: noSleep },
    );
    expect(r).toMatchObject({ kind: "found", attempts: 2 });
  });

  it("timeout en todos los intentos → kind timeout con la cantidad de intentos", async () => {
    const r = await attemptWithRetries(() => new Promise<never>(() => {}), {
      timeoutMs: 5, retries: 1, backoffMs: 0, sleep: noSleep,
    });
    expect(r.kind).toBe("timeout");
    expect(r.attempts).toBe(2);
  });

  it("al vencer, cancela la búsqueda (aborta su signal) antes de reintentar", async () => {
    const signals: AbortSignal[] = [];
    await attemptWithRetries(
      (signal) => {
        signals.push(signal);
        return new Promise<never>(() => {});
      },
      { timeoutMs: 5, retries: 1, backoffMs: 0, sleep: noSleep },
    );
    expect(signals).toHaveLength(2);
    expect(signals.every((s) => s.aborted)).toBe(true);
  });

  it("sin resultados del sitio → unavailable con el motivo", async () => {
    const r = await attemptWithRetries(async () => ({ status: "unavailable" as const, reason: "sin autos" }), {
      timeoutMs: 50, retries: 0, backoffMs: 0, sleep: noSleep,
    });
    expect(r).toEqual({ kind: "unavailable", reason: "sin autos", attempts: 1 });
  });
});

describe("competitorCheckResult", () => {
  it("ok si alguna ventana trajo precios, anotando lo que falló", () => {
    const r = competitorCheckResult([
      { offsetDays: 0, outcome: { kind: "found", attempts: 1 } },
      { offsetDays: 30, outcome: { kind: "timeout", attempts: 2, reason: "sin respuesta después de 60 s" } },
    ]);
    expect(r.status).toBe("ok");
    expect(r.error).toBe("+30 días: sin respuesta después de 60 s");
    expect(r.attempts).toBe(2);
  });
  it("timeout si ninguna trajo nada y alguna se colgó", () => {
    const r = competitorCheckResult([
      { offsetDays: 0, outcome: { kind: "error", attempts: 1, reason: "500" } },
      { offsetDays: 30, outcome: { kind: "timeout", attempts: 1, reason: "t" } },
    ]);
    expect(r.status).toBe("timeout");
    expect(r.error).toContain("Hoy: 500");
  });
  it("error si ninguna trajo nada sin timeouts", () => {
    expect(competitorCheckResult([{ offsetDays: 0, outcome: { kind: "unavailable", attempts: 1, reason: "x" } }]).status).toBe("error");
  });
  it("todo ok → sin error", () => {
    expect(competitorCheckResult([{ offsetDays: 0, outcome: { kind: "found", attempts: 1 } }])).toEqual({ status: "ok", error: null, attempts: 1 });
  });
});

describe("isStaleRun", () => {
  it("vencida pasado el umbral", () => {
    const now = new Date();
    expect(isStaleRun(new Date(now.getTime() - STALE_RUN_MS - 1), now)).toBe(true);
    expect(isStaleRun(new Date(now.getTime() - 60_000), now)).toBe(false);
  });
});

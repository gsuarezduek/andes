/**
 * Control de una corrida de precios automáticos: timeout y reintentos por
 * búsqueda, y el estado final de cada competidor. Lógica pura, sin Prisma —
 * testeada en `__tests__/run-control.test.ts`.
 */

/** Una corrida abierta hace más que esto se da por muerta (deploy, reinicio, cuelgue) y deja de trabar el botón. */
export const STALE_RUN_MS = 30 * 60 * 1000;

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`sin respuesta después de ${Math.round(ms / 1000)} s`);
    this.name = "TimeoutError";
  }
}

/** Rechaza con `TimeoutError` si la promesa no termina en `ms`. La promesa original sigue corriendo, pero su resultado se ignora. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Resultado de una búsqueda (competidor × ventana de fechas) después de los reintentos. */
export type AttemptOutcome<T> =
  | { kind: "found"; value: T; attempts: number }
  | { kind: "unavailable"; reason: string; attempts: number }
  | { kind: "timeout"; reason: string; attempts: number }
  | { kind: "error"; reason: string; attempts: number };

type RawAttempt<T> = { status: "found"; value: T } | { status: "unavailable"; reason: string };

/**
 * Corre `fn` con timeout y hasta `retries` reintentos (con espera creciente)
 * mientras no encuentre resultados: un fallo de red, un timeout o un "sin
 * resultados" del sitio pueden ser pasajeros.
 */
export async function attemptWithRetries<T>(
  fn: (signal: AbortSignal) => Promise<RawAttempt<T>>,
  opts: { timeoutMs: number; retries: number; backoffMs: number; sleep?: (ms: number) => Promise<void> },
): Promise<AttemptOutcome<T>> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let last: AttemptOutcome<T> = { kind: "error", reason: "sin intentos", attempts: 0 };
  for (let attempt = 1; attempt <= opts.retries + 1; attempt++) {
    // Cada intento con su propio AbortController: al vencer, se cancela la
    // búsqueda (cierra el navegador / corta el fetch) antes de reintentar.
    const controller = new AbortController();
    try {
      const raw = await withTimeout(fn(controller.signal), opts.timeoutMs);
      if (raw.status === "found") return { kind: "found", value: raw.value, attempts: attempt };
      last = { kind: "unavailable", reason: raw.reason, attempts: attempt };
    } catch (e) {
      last =
        e instanceof TimeoutError
          ? { kind: "timeout", reason: e.message, attempts: attempt }
          : { kind: "error", reason: e instanceof Error ? e.message : String(e), attempts: attempt };
      controller.abort();
    }
    if (attempt <= opts.retries) await sleep(opts.backoffMs * attempt);
  }
  return last;
}

export type CompetitorCheckResult = {
  status: "ok" | "error" | "timeout";
  /** null si todo salió bien; si algo falló, qué ventana y por qué (aunque el estado sea ok). */
  error: string | null;
  attempts: number;
};

/**
 * Estado final de un competidor según sus búsquedas (una por ventana Hoy/+30/+60):
 * `ok` si al menos una trajo precios (lo que falló queda anotado en `error`);
 * si ninguna trajo nada, `timeout` si alguna se colgó y `error` si no.
 */
export function competitorCheckResult(
  windows: { offsetDays: number; outcome: Pick<AttemptOutcome<unknown>, "kind" | "attempts"> & { reason?: string } }[],
): CompetitorCheckResult {
  const failures = windows
    .filter((w) => w.outcome.kind !== "found")
    .map((w) => `${w.offsetDays === 0 ? "Hoy" : `+${w.offsetDays} días`}: ${w.outcome.reason ?? w.outcome.kind}`);
  const attempts = windows.reduce((max, w) => Math.max(max, w.outcome.attempts), 0);
  const error = failures.length > 0 ? failures.join(" · ") : null;
  if (windows.some((w) => w.outcome.kind === "found")) return { status: "ok", error, attempts };
  if (windows.length === 0) return { status: "error", error: "sin ventanas de fecha configuradas", attempts };
  return { status: windows.some((w) => w.outcome.kind === "timeout") ? "timeout" : "error", error, attempts };
}

/** ¿Una corrida abierta está muerta? (empezó hace más de `STALE_RUN_MS` y nunca terminó). */
export function isStaleRun(startedAt: Date, now: Date): boolean {
  return now.getTime() - startedAt.getTime() > STALE_RUN_MS;
}

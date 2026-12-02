import "server-only";
import type { CompetitorCheckStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MANUAL_ADAPTER_KEY } from "./manual";
import { isStaleRun } from "./run-control";

export type AutoCompetitorStatus = {
  id: string;
  name: string;
  adapterKey: string;
  status: CompetitorCheckStatus | null;
  lastAttemptAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
  lastAttempts: number | null;
};

/** Estado de la búsqueda automática, para la lista en vivo (JSON: fechas como ISO). */
export type AutoUpdateStatus = {
  running: boolean;
  runStartedAt: string | null;
  /** El OK más reciente de cualquier competidor: nunca la hora de un intento fallido. */
  lastOkAt: string | null;
  competitors: AutoCompetitorStatus[];
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export async function getAutoUpdateStatus(now = new Date()): Promise<AutoUpdateStatus> {
  const [openRun, competitors] = await Promise.all([
    prisma.competitorCheckRun.findFirst({ where: { finishedAt: null }, orderBy: { startedAt: "desc" } }),
    prisma.competitor.findMany({
      where: { active: true, adapterKey: { not: MANUAL_ADAPTER_KEY } },
      orderBy: [{ ordering: "asc" }, { name: "asc" }],
    }),
  ]);
  const running = openRun != null && !isStaleRun(openRun.startedAt, now);
  const lastOk = competitors.reduce<Date | null>(
    (max, c) => (c.lastOkAt && (!max || c.lastOkAt > max) ? c.lastOkAt : max),
    null,
  );
  return {
    running,
    runStartedAt: running ? iso(openRun!.startedAt) : null,
    lastOkAt: iso(lastOk),
    competitors: competitors.map((c) => ({
      id: c.id,
      name: c.name,
      adapterKey: c.adapterKey,
      status: c.checkStatus,
      lastAttemptAt: iso(c.lastAttemptAt),
      lastOkAt: iso(c.lastOkAt),
      lastError: c.lastError,
      lastAttempts: c.lastAttempts,
    })),
  };
}

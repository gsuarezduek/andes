import "server-only";
import { prisma } from "@/lib/prisma";
import type { SyncResult } from "@prisma/client";

export async function finishRun(
  runId: string,
  result: SyncResult,
  competitorsChecked: number,
  pricesFound: number,
  errors: number,
  message: string,
): Promise<void> {
  await prisma.competitorCheckRun.update({
    where: { id: runId },
    data: {
      finishedAt: new Date(),
      result,
      competitorsChecked,
      pricesFound,
      errors,
      message: message.slice(0, 1000),
    },
  });
}

export function buildRunMessage(s: {
  competitorsChecked: number;
  pricesFound: number;
  errors: number;
  problems: string[];
}): string {
  const base = `${s.competitorsChecked} competidor(es) · ${s.pricesFound} precio(s) encontrado(s) · ${s.errors} error(es)`;
  if (s.problems.length === 0) return base;
  return `${base}\n${s.problems.slice(0, 10).join("\n")}`;
}

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

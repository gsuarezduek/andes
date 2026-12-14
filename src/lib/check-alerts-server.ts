import "server-only";
import type { TaskPriority } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateInput, formatTime, mendozaWallTimeToUtc } from "@/lib/datetime";
import { getChecks } from "@/lib/deferred-checks-server";
import { dateToKey, keyToDate } from "@/lib/rooms/dates";
import { hasAdminAccess, hasFinanceAccess, type Role } from "@/lib/user-permissions";
import { displayName } from "@/lib/user-display";
import { OPEN_TASK_WHERE } from "@/lib/task-status";
import {
  CHECK_ALERT_AUTHOR,
  CHECK_ALERT_HOUR,
  CHECK_ALERT_LINK,
  addDaysToKey,
  alertRunKey,
  alertsDueOn,
  buildCheckAlert,
  parseTaskAlertKey,
  taskAlertKey,
  type AlertCheck,
  type CheckAlertKind,
  type CheckAlertScope,
} from "@/lib/check-alerts";

/**
 * Aviso automático de cheques que se debitan (v211): crea las tareas de
 * `check-alerts.ts`. Lo corre el cron de `/api/sync` (cada 15 min) desde las
 * 07:00 de Mendoza; `/api/check-alerts` permite simularlo para otra fecha.
 *
 * - Una copia por cada usuario activo con acceso de admin (admin, Finanzas,
 *   Socio), así le aparece a cada uno en el Home y en el contador del menú.
 *   Marcar hecha una copia cierra las otras del mismo grupo (`Task.alertKey`,
 *   ver `completeTaskTx`).
 * - Los cheques de cuentas «Solo Finanzas» solo los ve quien tiene acceso de
 *   Finanzas: si ese día hay alguno, los admins comunes reciben una versión
 *   sin ellos.
 * - Idempotente: `TaskAlert` guarda la clave del aviso aunque se borren sus
 *   tareas, y dos crons a la vez se serializan con un advisory lock.
 * - Solo lee los cheques (`getChecks`): no toca saldos, débitos ni comisiones.
 */

const CHECK_ALERTS_LOCK_KEY = 74_211_001;

/** Cuánto se mira para atrás y para adelante buscando días especiales (feriados). */
const SPECIAL_DATES_WINDOW_DAYS = 15;

type Recipient = { id: string; name: string; scope: "std" | "fin" };

export type CheckAlertPreview = {
  kind: CheckAlertKind;
  dateKey: string;
  scope: CheckAlertScope;
  priority: TaskPriority;
  title: string;
  details: string;
  linkHref: string;
  assignedTo: string[];
};

export type CheckAlertRunSummary = {
  todayKey: string;
  dryRun: boolean;
  created: CheckAlertPreview[];
  skippedExisting: string[];
  reconciled: { updated: number; completed: number };
};

/** Cheques de una fecha de cobro (no anulados ni eliminados), confirmados o no. */
async function checksForDate(dateKey: string, canSeeFinanceOnly: boolean, now: Date): Promise<AlertCheck[]> {
  const rows = await getChecks({ status: "all", from: dateKey, to: dateKey, canSeeFinanceOnly, now });
  return rows
    .filter((r) => r.status !== "voided")
    .map((r) => ({
      checkNumber: r.checkNumber,
      amount: r.amount,
      commission: r.commission,
      currency: r.currency,
      accountName: r.accountName,
      recipientName: r.recipientName,
      categoryName: r.categoryName,
      description: r.description,
      confirmed: r.debitConfirmedAt != null,
    }));
}

async function getRecipients(): Promise<Recipient[]> {
  const users = await prisma.user.findMany({
    where: { active: true },
    select: { id: true, name: true, email: true, role: true, owner: true },
    orderBy: { name: "asc" },
  });
  return users
    .filter((u) => hasAdminAccess(u.role as Role))
    .map((u) => ({ id: u.id, name: displayName(u), scope: hasFinanceAccess(u.role as Role, u.owner) ? "fin" : "std" }));
}

async function getSpecialKeys(todayKey: string): Promise<Set<string>> {
  const rows = await prisma.specialDate.findMany({
    where: {
      date: {
        gte: keyToDate(addDaysToKey(todayKey, -SPECIAL_DATES_WINDOW_DAYS)),
        lte: keyToDate(addDaysToKey(todayKey, SPECIAL_DATES_WINDOW_DAYS)),
      },
    },
    select: { date: true },
  });
  return new Set(rows.map((r) => dateToKey(r.date)));
}

/** Las versiones de un aviso (una sola si ese día no hay cheques de cuentas «Solo Finanzas»). */
async function buildVersions(
  kind: CheckAlertKind,
  dateKey: string,
  recipients: Recipient[],
  now: Date,
): Promise<CheckAlertPreview[]> {
  const [std, fin] = await Promise.all([checksForDate(dateKey, false, now), checksForDate(dateKey, true, now)]);
  const priority: TaskPriority = kind === "soon" ? "normal" : "high";
  const groups: { scope: CheckAlertScope; checks: AlertCheck[]; to: Recipient[] }[] =
    std.length === fin.length
      ? [{ scope: "all", checks: std, to: recipients }]
      : [
          { scope: "std", checks: std, to: recipients.filter((r) => r.scope === "std") },
          { scope: "fin", checks: fin, to: recipients.filter((r) => r.scope === "fin") },
        ];
  const versions: CheckAlertPreview[] = [];
  for (const g of groups) {
    const alert = buildCheckAlert(kind, dateKey, g.checks);
    if (!alert || g.to.length === 0) continue;
    versions.push({
      kind,
      dateKey,
      scope: g.scope,
      priority,
      ...alert,
      linkHref: CHECK_ALERT_LINK,
      assignedTo: g.to.map((r) => r.name),
    });
  }
  return versions;
}

/**
 * Corre el aviso del día. `todayKey` simula otra fecha (con `dryRun`, para
 * ver qué tarea saldría sin crearla); sin él, usa hoy y no hace nada antes
 * de las 07:00 de Mendoza. Con `dryRun` no escribe nada.
 */
export async function runCheckDebitAlerts(
  opts: { now?: Date; todayKey?: string; dryRun?: boolean } = {},
): Promise<CheckAlertRunSummary | null> {
  const now = opts.now ?? new Date();
  const dryRun = opts.dryRun ?? false;
  const todayKey = opts.todayKey ?? formatDateInput(now);
  if (!opts.todayKey && formatTime(now) < CHECK_ALERT_HOUR) {
    return dryRun ? null : { todayKey, dryRun, created: [], skippedExisting: [], reconciled: await reconcileCheckAlertTasks(now) };
  }

  // Para simular una fecha futura, los cheques se leen "a ese día": así el
  // estado de cada uno es el que va a tener entonces.
  const asOf = opts.todayKey ? mendozaWallTimeToUtc(`${todayKey}T${CHECK_ALERT_HOUR}`) : now;
  const [recipients, specialKeys] = await Promise.all([getRecipients(), getSpecialKeys(todayKey)]);
  const due = alertsDueOn(todayKey, specialKeys);

  const created: CheckAlertPreview[] = [];
  const skippedExisting: string[] = [];
  const dueDate = mendozaWallTimeToUtc(`${todayKey}T00:00`);

  for (const { kind, dateKey } of due) {
    const runKey = alertRunKey(kind, dateKey);
    const versions = await buildVersions(kind, dateKey, recipients, asOf);
    // Sin cheques no se guarda la clave: si se carga uno más tarde ese día, el próximo cron avisa.
    if (versions.length === 0) continue;
    if (dryRun) {
      const exists = await prisma.taskAlert.findUnique({ where: { key: runKey } });
      if (exists) skippedExisting.push(runKey);
      created.push(...versions);
      continue;
    }
    const made = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CHECK_ALERTS_LOCK_KEY})`;
      if (await tx.taskAlert.findUnique({ where: { key: runKey } })) return false;
      await tx.taskAlert.create({ data: { key: runKey } });
      for (const v of versions) {
        for (const r of recipients.filter((x) => v.scope === "all" || x.scope === v.scope)) {
          await tx.task.create({
            data: {
              text: v.title,
              details: v.details,
              linkHref: v.linkHref,
              alertKey: taskAlertKey(kind, dateKey, v.scope),
              priority: v.priority,
              dueDate,
              assignedToId: r.id,
              assignedToName: r.name,
              createdByName: CHECK_ALERT_AUTHOR,
            },
          });
        }
      }
      return true;
    });
    if (made) created.push(...versions);
    else skippedExisting.push(runKey);
  }

  const reconciled = dryRun ? { updated: 0, completed: 0 } : await reconcileCheckAlertTasks(now);
  return { todayKey, dryRun, created, skippedExisting, reconciled };
}

/**
 * Mantiene al día los avisos pendientes: si a un cheque le cambian la fecha,
 * lo anulan o se carga otro, el título y el detalle se rehacen. Se cierran
 * solos (hechos por «Andes (automático)») cuando ya no queda ningún cheque
 * esa fecha, cuando todos se confirmaron con «Marcar como debitado», o —los
 * preventivos— cuando llega el día del cobro (lo reemplaza el aviso del día).
 */
export async function reconcileCheckAlertTasks(now: Date = new Date()): Promise<{ updated: number; completed: number }> {
  const todayKey = formatDateInput(now);
  const tasks = await prisma.task.findMany({
    where: { ...OPEN_TASK_WHERE, alertKey: { startsWith: "checks:" } },
    select: { id: true, alertKey: true, text: true, details: true, status: true },
  });
  const byKey = new Map<string, typeof tasks>();
  for (const t of tasks) byKey.set(t.alertKey!, [...(byKey.get(t.alertKey!) ?? []), t]);

  let updated = 0;
  let completed = 0;
  for (const [key, group] of byKey) {
    const parsed = parseTaskAlertKey(key);
    if (!parsed) continue;
    const checks = await checksForDate(parsed.dateKey, parsed.scope === "fin", now);
    const superseded = parsed.kind !== "day" && parsed.dateKey <= todayKey;
    const allConfirmed = checks.length > 0 && checks.every((c) => c.confirmed);
    if (superseded || checks.length === 0 || allConfirmed) {
      // Una por una, para guardar el estado previo y dejar la línea en el hilo (v227).
      for (const t of group) {
        const res = await prisma.task.updateMany({
          where: { id: t.id, status: t.status },
          data: { status: "done", statusBeforeDone: t.status, completedById: null, completedByName: CHECK_ALERT_AUTHOR, completedAt: now },
        });
        if (res.count === 0) continue;
        await prisma.taskComment.create({
          data: { taskId: t.id, kind: "status_change", fromStatus: t.status, toStatus: "done", authorName: CHECK_ALERT_AUTHOR, createdAt: now },
        });
        completed += 1;
      }
      continue;
    }
    const alert = buildCheckAlert(parsed.kind, parsed.dateKey, checks)!;
    const stale = group.filter((t) => t.text !== alert.title || t.details !== alert.details).map((t) => t.id);
    if (stale.length) {
      const res = await prisma.task.updateMany({
        where: { id: { in: stale }, ...OPEN_TASK_WHERE },
        data: { text: alert.title, details: alert.details },
      });
      updated += res.count;
    }
  }
  return { updated, completed };
}

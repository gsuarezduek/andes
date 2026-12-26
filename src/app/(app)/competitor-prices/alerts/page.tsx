import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import Link from "next/link";
import type { CompetitorAlertRule, CompetitorAlertStatus, Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { getCompetitorPriceSettings } from "@/lib/competitor-prices/settings";
import { RULE_LABELS, rangeLabel } from "@/lib/competitor-prices/alert-rules";
import { getLoadQuality } from "@/lib/competitor-prices/alerts";
import { seasonLabelsFor } from "@/lib/competitor-prices/seasons";
import { ButtonLink } from "@/components/ui/button";
import { FleetTabs } from "@/components/rooms/fleet-tabs";
import { CompetitorPricesNav } from "../nav";
import { AlertList, MarkAllSeenButton, type AlertView } from "./alert-list";

export const metadata: Metadata = { title: "Alertas — Precios de la competencia — Andes" };

const STATUS_FILTERS = [
  { value: "open", label: "Abiertas" },
  { value: "new", label: "Nuevas" },
  { value: "seen", label: "Vistas" },
  { value: "resolved", label: "Resueltas" },
  { value: "all", label: "Todas" },
] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number]["value"];

const RULES = Object.keys(RULE_LABELS) as CompetitorAlertRule[];
const LIMIT = 200;

export default async function CompetitorAlertsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; rule?: string; category?: string; offset?: string }>;
}) {
  await requireUser();
  const sp = await searchParams;
  const status: StatusFilter = STATUS_FILTERS.some((f) => f.value === sp.status) ? (sp.status as StatusFilter) : "open";
  const rule = RULES.includes(sp.rule as CompetitorAlertRule) ? (sp.rule as CompetitorAlertRule) : null;
  const offset = sp.offset != null && sp.offset !== "" && Number.isFinite(Number(sp.offset)) ? Number(sp.offset) : null;
  const categoryId = sp.category || null;

  const statusWhere: Record<StatusFilter, CompetitorAlertStatus[] | null> = {
    open: ["new", "seen"],
    new: ["new"],
    seen: ["seen"],
    resolved: ["resolved"],
    all: null,
  };
  const where: Prisma.CompetitorAlertWhereInput = {
    ...(statusWhere[status] ? { status: { in: statusWhere[status] } } : {}),
    ...(rule ? { rule } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(offset != null ? { offsetDays: offset } : {}),
  };

  const [alerts, newCount, categories, priceSettings, quality, seasons] = await Promise.all([
    prisma.competitorAlert.findMany({
      where,
      orderBy: status === "resolved" ? { resolvedAt: "desc" } : { createdAt: "desc" },
      take: LIMIT,
    }),
    prisma.competitorAlert.count({ where: { status: "new" } }),
    prisma.competitorCategory.findMany({ orderBy: { ordering: "asc" }, select: { id: true, label: true } }),
    getCompetitorPriceSettings(),
    getLoadQuality(),
    prisma.competitorSeason.findMany({ orderBy: { fromMonthDay: "asc" } }),
  ]);
  const missing = quality.views.reduce((n, v) => n + v.counts.missing, 0);

  const views: AlertView[] = alerts.map((a) => ({
    id: a.id,
    rule: a.rule,
    status: a.status,
    title: a.title,
    message: a.message,
    categoryId: a.categoryId,
    offsetDays: a.offsetDays,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    resolvedAt: a.resolvedAt,
    resolvedByName: a.resolvedByName,
    resolutionReason: a.resolutionReason,
    snoozed: a.snoozed,
    suggestedAction: a.suggestedAction,
    // Temporada alta del retiro de la alerta (se calcula al mostrar: no cambia la alerta).
    seasons: seasonLabelsFor(
      a.payload && typeof a.payload === "object" && "targetKey" in a.payload ? String(a.payload.targetKey) : null,
      seasons,
    ),
  }));

  const href = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const merged = { status, rule, category: categoryId, offset: offset != null ? String(offset) : null, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "status" && v === "open")) q.set(k, v);
    const qs = q.toString();
    return `/competitor-prices/alerts${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <FleetTabs active="competitors" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Alertas</h1>
            <HelpTip>
              Lo que pide atención en la comparación. Se revisan solas después de cada carga y una vez por día.
            </HelpTip>
          </div>
        </div>
        <ButtonLink href="/competitor-prices/alerts/settings" variant="secondary" className="shrink-0">
          Configurar
        </ButtonLink>
      </div>

      <CompetitorPricesNav active="/competitor-prices/alerts" />

      <Link
        href="/competitor-prices/load"
        className={`rounded-xl border px-4 py-3 text-sm hover:bg-foreground/[0.03] ${missing > 0 ? "border-red-500/30" : "border-foreground/10"}`}
      >
        <span className="font-medium">Calidad de la carga: </span>
        {missing === 0 ? (
          <span className="text-emerald-700 dark:text-emerald-400">
            todo cotizado en {quality.views.map((v) => rangeLabel(v.offsetDays)).join(" y ")} ✓
          </span>
        ) : (
          <span>
            {quality.views
              .filter((v) => v.counts.missing > 0)
              .map((v) => `${rangeLabel(v.offsetDays)} faltan ${v.counts.missing}`)
              .join(" · ")}{" "}
            <span className="text-foreground/50">→ completar en Cargar precios</span>
          </span>
        )}
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {STATUS_FILTERS.map((f) => (
            <Link
              key={f.value}
              href={href({ status: f.value })}
              aria-current={f.value === status ? "true" : undefined}
              className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium ${
                f.value === status ? "bg-foreground/10 text-foreground" : "text-foreground/60 hover:bg-foreground/5"
              }`}
            >
              {f.label}
              {f.value === "new" && newCount > 0 ? ` (${newCount})` : ""}
            </Link>
          ))}
        </div>
        {newCount > 0 ? <MarkAllSeenButton count={newCount} /> : null}
      </div>

      <form method="get" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {status !== "open" ? <input type="hidden" name="status" value={status} /> : null}
        <FilterSelect name="rule" label="Regla" value={rule ?? ""}>
          <option value="">Todas</option>
          {RULES.map((r) => (
            <option key={r} value={r}>
              {RULE_LABELS[r]}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect name="category" label="Categoría" value={categoryId ?? ""}>
          <option value="">Todas</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect name="offset" label="Vista" value={offset != null ? String(offset) : ""}>
          <option value="">Todas</option>
          {priceSettings.offsetsDays.map((o) => (
            <option key={o} value={o}>
              {rangeLabel(o)}
            </option>
          ))}
        </FilterSelect>
        <div className="flex items-end">
          <button
            type="submit"
            className="w-full rounded-lg border border-foreground/15 px-3 py-2.5 text-sm font-medium hover:bg-foreground/5"
          >
            Filtrar
          </button>
        </div>
      </form>

      <AlertList alerts={views} />
      {alerts.length === LIMIT ? (
        <p className="text-xs text-foreground/50">Se muestran las {LIMIT} más recientes; filtrá para ver otras.</p>
      ) : null}
    </div>
  );
}

function FilterSelect({
  name,
  label,
  value,
  children,
}: {
  name: string;
  label: string;
  value: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-foreground/60">
      {label}
      <select
        name={name}
        defaultValue={value}
        className="rounded-lg border border-foreground/15 bg-background px-2 py-2.5 text-sm text-foreground"
      >
        {children}
      </select>
    </label>
  );
}

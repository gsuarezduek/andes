import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { SectionHeading } from "@/components/ui/section-heading";
import { formatDate, formatDateTime } from "@/lib/datetime";
import {
  LLM_FEATURES,
  formatTokens,
  formatUsd,
  llmFeatureLabel,
  llmModelLabel,
  totalInputTokens,
} from "@/lib/llm-usage/pricing";
import { currentMonth, isMonthKey, monthLabel, shiftMonth } from "@/lib/llm-usage/months";
import { getLlmUsageHistory, getLlmUsageMonthDetail, getLlmUsageSince, type LlmUsageTotals } from "@/lib/llm-usage/queries";
import { SettingsBackLink } from "@/components/settings/settings-back-link";
import { getLlmKeyStatus } from "@/lib/llm-key";
import { LlmKeyCard, type LlmKeyCardStatus } from "./llm-key-card";

export const metadata: Metadata = { title: "Consumo de IA — Andes" };
export const dynamic = "force-dynamic";

function Cost({ t }: { t: LlmUsageTotals }) {
  return (
    <span>
      {formatUsd(t.costUsd)}
      {t.hasUnpriced && <span title="Hay usos con un modelo sin precio cargado: el costo real es mayor."> *</span>}
    </span>
  );
}

function TokenLine({ t }: { t: LlmUsageTotals }) {
  return (
    <span>
      {t.uses.toLocaleString("es-AR")} {t.uses === 1 ? "uso" : "usos"} · {formatTokens(totalInputTokens(t))} entrada ·{" "}
      {formatTokens(t.outputTokens)} salida
    </span>
  );
}

function ShareBar({ ratio }: { ratio: number }) {
  const pct = Math.min(100, Math.max(0, ratio * 100));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10" aria-hidden="true">
      <div className="h-full bg-foreground/50" style={{ width: `${pct}%` }} />
    </div>
  );
}

export default async function AiUsagePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireAdmin();
  const { month: rawMonth } = await searchParams;
  const thisMonth = currentMonth();
  const month = isMonthKey(rawMonth) && rawMonth <= thisMonth ? rawMonth : thisMonth;

  const [detail, history, since, keyStatus] = await Promise.all([
    getLlmUsageMonthDetail(month),
    getLlmUsageHistory(),
    getLlmUsageSince(),
    // La clave la ve y la cambia solo el propietario (con "Ver como…", tampoco).
    user.owner ? getLlmKeyStatus() : null,
  ]);
  const keyCard: LlmKeyCardStatus | null = keyStatus && {
    source: keyStatus.source,
    last4: keyStatus.last4,
    hasEnvKey: keyStatus.hasEnvKey,
    updatedLabel: keyStatus.updatedAt
      ? `Cargada${keyStatus.updatedByName ? ` por ${keyStatus.updatedByName}` : ""} el ${formatDateTime(keyStatus.updatedAt)}.`
      : null,
  };
  const { totals } = detail;
  const shareBase = totals.costUsd > 0 ? totals.costUsd : null;

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-8">
      <div>
        <SettingsBackLink />
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Consumo de IA</h1>
          <HelpTip>
            Tokens que usó Claude en Andes y su costo estimado, por mes y por herramienta.
          </HelpTip>
        </div>
      </div>

      {keyCard && <LlmKeyCard status={keyCard} />}

      {/* Mes elegido */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            href={`/settings/ai-usage?month=${shiftMonth(month, -1)}`}
            className="rounded-lg px-3 py-2 text-lg text-foreground/60 hover:bg-foreground/5"
            aria-label="Mes anterior"
          >
            ‹
          </Link>
          <h2 className="text-lg font-semibold">{monthLabel(month)}</h2>
          {month < thisMonth ? (
            <Link
              href={`/settings/ai-usage?month=${shiftMonth(month, 1)}`}
              className="rounded-lg px-3 py-2 text-lg text-foreground/60 hover:bg-foreground/5"
              aria-label="Mes siguiente"
            >
              ›
            </Link>
          ) : (
            <span className="px-3 py-2 text-lg text-foreground/20" aria-hidden="true">›</span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-foreground/10 p-4">
            <p className="text-xs text-foreground/60">Costo estimado</p>
            <p className="text-2xl font-bold"><Cost t={totals} /></p>
          </div>
          <div className="rounded-xl border border-foreground/10 p-4">
            <p className="text-xs text-foreground/60">Usos</p>
            <p className="text-2xl font-bold">{totals.uses.toLocaleString("es-AR")}</p>
          </div>
          <div className="rounded-xl border border-foreground/10 p-4">
            <p className="text-xs text-foreground/60">Tokens de entrada</p>
            <p className="text-lg font-semibold">{formatTokens(totalInputTokens(totals))}</p>
            <p className="text-xs text-foreground/50">
              {formatTokens(totals.cacheReadTokens)} leídos de caché · {formatTokens(totals.cacheWriteTokens)} escritos
            </p>
          </div>
          <div className="rounded-xl border border-foreground/10 p-4">
            <p className="text-xs text-foreground/60">Tokens de salida</p>
            <p className="text-lg font-semibold">{formatTokens(totals.outputTokens)}</p>
            <p className="text-xs text-foreground/50">{totals.calls.toLocaleString("es-AR")} llamadas a la API</p>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeading description="Qué parte de Andes usó la IA en el mes.">Por herramienta</SectionHeading>
        {detail.byFeature.length === 0 ? (
          <p className="rounded-xl border border-foreground/10 p-4 text-sm text-foreground/60">Sin consumo registrado este mes.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4 text-sm">
            {detail.byFeature.map((g) => (
              <li key={g.key} className="flex flex-col gap-1.5 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{llmFeatureLabel(g.key)}</span>
                  <span className="font-semibold"><Cost t={g} /></span>
                </div>
                <p className="text-xs text-foreground/60"><TokenLine t={g} /></p>
                {shareBase && <ShareBar ratio={g.costUsd / shareBase} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      {detail.byModel.length > 0 && (
        <section className="flex flex-col gap-4">
          <SectionHeading description="El modelo del bot se elige en Bot → Personalidad.">Por modelo</SectionHeading>
          <ul className="flex flex-col divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4 text-sm">
            {detail.byModel.map((g) => (
              <li key={g.key} className="flex flex-col gap-1 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{llmModelLabel(g.key)}</span>
                  <span className="font-semibold"><Cost t={g} /></span>
                </div>
                <p className="text-xs text-foreground/60"><TokenLine t={g} /></p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-4">
        <SectionHeading description="Tocá un mes para ver el detalle.">Historial por mes</SectionHeading>
        {history.length === 0 ? (
          <p className="rounded-xl border border-foreground/10 p-4 text-sm text-foreground/60">Todavía no hay consumo registrado.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10 text-sm">
            {history.map((h) => (
              <li key={h.month}>
                <Link
                  href={`/settings/ai-usage?month=${h.month}`}
                  className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-foreground/[0.03] ${
                    h.month === month ? "bg-foreground/[0.05]" : ""
                  }`}
                >
                  <div>
                    <p className="font-medium">{monthLabel(h.month)}</p>
                    <p className="text-xs text-foreground/60"><TokenLine t={h} /></p>
                  </div>
                  <span className="font-semibold"><Cost t={h} /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-col gap-2 text-xs text-foreground/50">
        <p>
          El costo es una estimación con los precios de lista de Anthropic en dólares, calculada al momento de cada uso. La
          factura real está en la consola de Anthropic (console.anthropic.com → Usage / Cost).
        </p>
        <p>
          {since
            ? `Andes registra el consumo desde el ${formatDate(since)}; lo anterior no quedó guardado.`
            : "Andes registra el consumo desde esta versión; lo anterior no quedó guardado."}{" "}
          Los tokens leídos de caché cuestan entre 10 y 20 veces menos que los normales; escribirlos cuesta más que un
          token normal (1,25 veces, o el doble con el caché de 1 hora del bot), así que conviene que se lean mucho más de lo
          que se escriben.
        </p>
        <p>
          Herramientas que se miden: {Object.values(LLM_FEATURES).map((f) => f.label).join(", ")}.
        </p>
        {(totals.hasUnpriced || history.some((h) => h.hasUnpriced)) && (
          <p>* Incluye usos con un modelo que no tiene precio cargado en Andes: no suman al costo.</p>
        )}
      </div>
    </div>
  );
}

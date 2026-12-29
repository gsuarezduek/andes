import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { SETTINGS_SECTIONS } from "@/lib/settings-catalog";
import { getCloudStatus, getSettingsOverview } from "@/lib/settings-overview-server";
import type { SettingsStatus } from "@/lib/settings-overview";
import { SettingsIcon } from "@/components/settings/settings-icon";
import { SectionTitle } from "@/components/ui/section-title";

export const metadata: Metadata = { title: "Configuración — Andes" };
export const dynamic = "force-dynamic";

const TONE: Record<SettingsStatus["tone"], string> = {
  ok: "text-emerald-700 dark:text-emerald-400",
  warn: "text-amber-700 dark:text-amber-400",
  muted: "text-foreground/50",
};

function StatusText({ status }: { status: SettingsStatus }) {
  return (
    <span className={`text-xs font-medium ${TONE[status.tone]}`}>
      {status.tone === "warn" && <span aria-hidden="true">⚠ </span>}
      {status.text}
    </span>
  );
}

/** Llega después que la página: recorrer los archivos de R2 tarda segundos (v303). */
async function CloudStatus() {
  const status = await getCloudStatus();
  return status && <StatusText status={status} />;
}

export default async function SettingsPage() {
  await requireAdmin();
  const { status, pendings } = await getSettingsOverview();

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Configuración</h1>
      </div>

      {pendings.length > 0 && (
        <section className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4">
          <h2 className="text-sm font-semibold text-amber-800 dark:text-amber-300">
            {pendings.length === 1 ? "Falta configurar 1 cosa" : `Falta configurar ${pendings.length} cosas`}
          </h2>
          <ul className="flex flex-col gap-2 text-sm">
            {pendings.map((p) => (
              <li key={p.text}>
                <Link href={p.href} className="group flex items-start gap-2">
                  <span aria-hidden="true" className="mt-[7px] size-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span className="flex-1 group-hover:underline">{p.text}</span>
                  <span aria-hidden="true" className="text-foreground/40">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {SETTINGS_SECTIONS.map((section) => (
        <section key={section.title} className="flex flex-col gap-2">
          <SectionTitle>{section.title}</SectionTitle>
          <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
            {section.items.map((item) => {
              const s = status[item.id];
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-foreground/[0.03]"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.06] text-foreground/70">
                      <SettingsIcon name={item.icon} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-medium">{item.title}</span>
                        {item.id === "settings-cloud" ? (
                          <Suspense fallback={<span className="text-xs text-foreground/40">Calculando…</span>}>
                            <CloudStatus />
                          </Suspense>
                        ) : (
                          s && <StatusText status={s} />
                        )}
                      </span>
                      <span className="block text-sm text-foreground/60">{item.description}</span>
                    </span>
                    <span aria-hidden="true" className="text-foreground/40">›</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { SETTINGS_SECTIONS } from "@/lib/settings-catalog";
import { SettingsIcon } from "@/components/settings/settings-icon";
import { SectionTitle } from "@/components/ui/section-title";

export const metadata: Metadata = { title: "Configuración — Andes" };

export default async function SettingsPage() {
  await requireAdmin();

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Configuración</h1>
        <p className="text-sm text-foreground/60">Ajustes generales de la aplicación.</p>
      </div>

      {SETTINGS_SECTIONS.map((section) => (
        <section key={section.title} className="flex flex-col gap-2">
          <SectionTitle>{section.title}</SectionTitle>
          <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
            {section.items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-foreground/[0.03]"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.06] text-foreground/70">
                    <SettingsIcon name={item.icon} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{item.title}</span>
                    <span className="block text-sm text-foreground/60">{item.description}</span>
                  </span>
                  <span aria-hidden="true" className="text-foreground/40">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

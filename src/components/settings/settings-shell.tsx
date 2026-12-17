"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SETTINGS_SECTIONS, activeSettingsHref } from "@/lib/settings-catalog";
import { SettingsIcon } from "@/components/settings/settings-icon";

/**
 * Dos paneles en computadora (v236): el menú de Configuración fijo a la
 * izquierda y la pantalla a la derecha. En el celular, y en `/settings`
 * (que ya es el menú, con estados y avisos), se ve solo la pantalla.
 */
export function SettingsShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/settings") return <>{children}</>;
  const active = activeSettingsHref(pathname);

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
      <nav
        aria-label="Configuración"
        className="hidden lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100vh-6.5rem)] lg:flex-col lg:gap-4 lg:self-start lg:overflow-y-auto lg:pb-4"
      >
        <Link href="/settings" className="px-2 text-sm font-semibold text-foreground/80 hover:text-foreground">
          Configuración
        </Link>
        {SETTINGS_SECTIONS.map((section) => (
          <div key={section.title} className="flex flex-col gap-0.5">
            <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-foreground/45">{section.title}</p>
            {section.items.map((item) => {
              const isActive = item.href === active;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors ${
                    isActive
                      ? "bg-foreground/[0.07] font-medium text-foreground"
                      : "text-foreground/70 hover:bg-foreground/[0.04] hover:text-foreground"
                  }`}
                >
                  <SettingsIcon name={item.icon} className="size-4 shrink-0" />
                  <span className="truncate">{item.title}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      {/* Las pantallas se centran solas (`mx-auto`); al lado del menú quedan alineadas a la izquierda. */}
      <div className="min-w-0 lg:[&>*]:ml-0">{children}</div>
    </div>
  );
}

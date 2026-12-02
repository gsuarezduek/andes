import Link from "next/link";
import { countNewCompetitorAlerts } from "@/lib/competitor-prices/alerts";

const items = [
  { href: "/competitor-prices", label: "Comparación" },
  { href: "/competitor-prices/overview", label: "Panorama" },
  { href: "/competitor-prices/alerts", label: "Alertas" },
  { href: "/competitor-prices/load", label: "Cargar precios" },
  { href: "/competitor-prices/competitors", label: "Competidores" },
  { href: "/competitor-prices/categories", label: "Categorías" },
] as const;

/**
 * Sub-navegación de la sección (cada vista es su propia página — no es TabBar
 * porque son rutas reales, no estado en memoria). "Alertas" lleva la cantidad
 * de alertas nuevas (v136).
 */
export async function CompetitorPricesNav({ active }: { active: (typeof items)[number]["href"] }) {
  const newAlerts = await countNewCompetitorAlerts();
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          aria-current={it.href === active ? "page" : undefined}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
            it.href === active
              ? "bg-foreground text-background"
              : "border border-foreground/15 text-foreground/60 hover:border-foreground/30"
          }`}
        >
          {it.label}
          {it.href === "/competitor-prices/alerts" && newAlerts > 0 ? (
            <span
              aria-label={`${newAlerts} nuevas`}
              className="rounded-full bg-red-600 px-1.5 text-[10px] font-semibold leading-4 text-white"
            >
              {newAlerts}
            </span>
          ) : null}
        </Link>
      ))}
    </div>
  );
}

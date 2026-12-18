import Link from "next/link";

/** Alterna entre Vehículos, Terceros, Permisos, GPS, Tarifas, Competencia y Habitaciones (mismo lugar del menú, siete listados). En el celular pasa a dos líneas si no entra. */
export function FleetTabs({
  active,
}: {
  active: "vehicles" | "thirdParty" | "permits" | "fines" | "gps" | "rates" | "competitors" | "rooms";
}) {
  const tab = (href: string, label: string, isActive: boolean) => (
    <Link
      href={href}
      aria-current={isActive ? "page" : undefined}
      className={`shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
        isActive ? "bg-foreground text-background" : "text-foreground/60 hover:bg-foreground/5"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <div className="flex w-fit max-w-full flex-wrap gap-1 rounded-lg border border-foreground/15 p-1">
      {tab("/vehicles", "Vehículos", active === "vehicles")}
      {tab("/third-party-vehicles", "Terceros", active === "thirdParty")}
      {tab("/permits", "Permisos", active === "permits")}
      {tab("/fines", "Multas", active === "fines")}
      {tab("/gps", "GPS", active === "gps")}
      {tab("/rates", "Tarifas", active === "rates")}
      {tab("/competitor-prices", "Competencia", active === "competitors")}
      {tab("/rooms", "Habitaciones", active === "rooms")}
    </div>
  );
}

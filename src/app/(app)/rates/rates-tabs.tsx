import Link from "next/link";

/** Dentro de Vehículos → Tarifas: lo que cobra hoy la web (v220) y los precios en dólares de Andes (v267). */
export function RatesTabs({ active }: { active: "web" | "prices" }) {
  const tab = (href: string, label: string, isActive: boolean) => (
    <Link
      href={href}
      aria-current={isActive ? "page" : undefined}
      className={`border-b-2 px-1 pb-1.5 text-sm font-medium transition-colors ${
        isActive ? "border-foreground text-foreground" : "border-transparent text-foreground/55 hover:text-foreground"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <nav className="flex gap-5 border-b border-foreground/10">
      {tab("/rates", "En la web hoy", active === "web")}
      {tab("/rates/prices", "Precios en USD", active === "prices")}
    </nav>
  );
}

import Link from "next/link";

/**
 * «‹ Configuración» arriba del título de cada pantalla de Configuración (v234),
 * en el mismo lugar en todas, en vez de un botón «Volver» al final. En
 * computadora, el que vuelve a la lista se esconde: ya está el menú de la
 * izquierda (`SettingsShell`, v236).
 */
export function SettingsBackLink({ href = "/settings", label = "Configuración" }: { href?: string; label?: string }) {
  return (
    <Link
      href={href}
      className={`-ml-1 mb-1 ${href === "/settings" ? "lg:hidden" : ""} flex w-fit items-center gap-0.5 rounded-md px-1 py-0.5 text-sm text-foreground/60 transition-colors hover:text-foreground`}
    >
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-4"
        aria-hidden="true"
      >
        <path d="m12.5 4.5-5 5.5 5 5.5" />
      </svg>
      {label}
    </Link>
  );
}

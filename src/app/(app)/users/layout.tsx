import { SettingsShell } from "@/components/settings/settings-shell";

/** Menú de Configuración a la izquierda en computadora (v236). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <SettingsShell>{children}</SettingsShell>;
}

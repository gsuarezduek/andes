import { CajaSubTabBar, CajaTabBar, type CajaTabBarItem } from "./caja-tab-bar";
import { CAJA_TABS, cajaHref, resolveCajaSection, type CajaSectionKey } from "./caja-sections";

/**
 * Las mismas pestañas de `CajaTabs`, de solo navegación (links a
 * `/caja?tab=…`), para las páginas que viven fuera de `/caja`: proveedor,
 * asociado, cuenta propia, Caja fuerte y Cheques. Resalta la pestaña (y la
 * sub-pestaña) de la que se vino, así se salta a otra sección sin pasar
 * primero por Movimientos.
 */
export function CajaSectionNav({
  active,
  showSaldos = true,
  showAsociados = true,
}: {
  /** Pestaña o sub-pestaña de la página (`proveedores`, `asociados`, `saldos`, `cheques`…). */
  active: CajaSectionKey;
  /** Saldos (y Cheques) son solo admin: las páginas de proveedor/asociado las ocultan para un no-admin. */
  showSaldos?: boolean;
  /** Asociados es solo admin: la página de un proveedor la oculta para un no-admin. */
  showAsociados?: boolean;
}) {
  const { tab, sub } = resolveCajaSection(active);
  const tabs: CajaTabBarItem[] = CAJA_TABS.filter((t) => t.key !== "saldos" || showSaldos).map((t) => ({
    key: t.key,
    label: t.label,
    href: cajaHref(t.key),
  }));
  const subs: CajaTabBarItem[] =
    tab === "saldos"
      ? [
          { key: "cuentas", label: "Cuentas", href: cajaHref("saldos", "cuentas") },
          { key: "cheques", label: "Cheques", href: cajaHref("saldos", "cheques") },
        ]
      : tab === "proveedores" && showAsociados
        ? [
            { key: "proveedores", label: "Proveedores", href: cajaHref("proveedores", "proveedores") },
            { key: "asociados", label: "Asociados", href: cajaHref("proveedores", "asociados") },
          ]
        : [];

  return (
    <div className="flex flex-col gap-3">
      <CajaTabBar items={tabs} active={tab} />
      {subs.length > 0 && <CajaSubTabBar items={subs} active={sub ?? subs[0].key} />}
    </div>
  );
}

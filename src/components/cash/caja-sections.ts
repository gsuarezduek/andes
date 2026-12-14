/**
 * Secciones de Caja (v214): cuatro pestañas que entran a lo ancho del celular,
 * cada una con sub-pestañas adentro.
 *
 * - Movimientos: el día a día.
 * - Pendientes: lo que hay que resolver (cambios a aprobar, señas sin
 *   confirmar, reservas terminadas con saldo, descuento en efectivo sin
 *   marcar) + Garantías + Facturación.
 * - Cuentas ctes.: Proveedores + Asociados (Asociados solo admin).
 * - Saldos (solo admin): cuentas propias + Cheques (página aparte,
 *   `/caja/cheques`).
 *
 * Puro, sin directiva: lo usan `CajaTabs` (cliente), `CajaSectionNav` y la
 * página (servidor). Los links viejos (`?tab=garantias`, `?tab=asociados`,
 * la pestaña Cheques) se traducen con `resolveCajaSection`.
 */

export type CajaTabKey = "movimientos" | "pendientes" | "proveedores" | "saldos";

export type CajaSubKey =
  | "resolver"
  | "garantias"
  | "facturacion"
  | "proveedores"
  | "asociados"
  | "cuentas"
  | "cheques";

/** Lo que puede pedir una URL o una página de detalle: una pestaña o una sub-pestaña. */
export type CajaSectionKey = CajaTabKey | Exclude<CajaSubKey, "resolver" | "cuentas">;

export const CAJA_TABS: { key: CajaTabKey; label: string }[] = [
  { key: "movimientos", label: "Movimientos" },
  { key: "pendientes", label: "Pendientes" },
  { key: "proveedores", label: "Cuentas ctes." },
  { key: "saldos", label: "Saldos" },
];

const SUB_PARENT: Record<CajaSubKey, CajaTabKey> = {
  resolver: "pendientes",
  garantias: "pendientes",
  facturacion: "pendientes",
  proveedores: "proveedores",
  asociados: "proveedores",
  cuentas: "saldos",
  cheques: "saldos",
};

/** Sub-pestaña con la que abre cada pestaña. */
export const DEFAULT_SUB: Partial<Record<CajaTabKey, CajaSubKey>> = {
  pendientes: "resolver",
  proveedores: "proveedores",
  saldos: "cuentas",
};

/**
 * `?tab=` (+ `?sub=`) → pestaña y sub-pestaña. Acepta las claves viejas
 * (`garantias`, `facturacion`, `asociados`, `cheques`) como pestaña: caen en
 * la nueva que las contiene. Algo desconocido abre Movimientos.
 */
export function resolveCajaSection(
  tab: string | null | undefined,
  sub?: string | null,
): { tab: CajaTabKey; sub?: CajaSubKey } {
  const asTab = CAJA_TABS.find((t) => t.key === tab)?.key;
  if (asTab && asTab !== "proveedores") {
    const s = isSubOf(sub, asTab) ? sub : DEFAULT_SUB[asTab];
    return s ? { tab: asTab, sub: s } : { tab: asTab };
  }
  // «proveedores» es a la vez pestaña y sub-pestaña: con `sub` válido manda el sub.
  if (asTab === "proveedores") {
    return { tab: "proveedores", sub: isSubOf(sub, "proveedores") ? sub : "proveedores" };
  }
  if (tab && tab in SUB_PARENT) {
    const key = tab as CajaSubKey;
    return { tab: SUB_PARENT[key], sub: key };
  }
  return { tab: "movimientos" };
}

function isSubOf(sub: string | null | undefined, tab: CajaTabKey): sub is CajaSubKey {
  return sub != null && sub in SUB_PARENT && SUB_PARENT[sub as CajaSubKey] === tab;
}

/** URL de una pestaña (y sub-pestaña) de `/caja`. Cheques es su propia página. */
export function cajaHref(tab: CajaTabKey, sub?: CajaSubKey): string {
  if (sub === "cheques") return "/caja/cheques";
  if (tab === "movimientos") return "/caja";
  const q = new URLSearchParams({ tab });
  if (sub && sub !== DEFAULT_SUB[tab]) q.set("sub", sub);
  return `/caja?${q.toString()}`;
}

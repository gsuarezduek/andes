/**
 * Secciones de Caja (mismas que las pestañas de `CajaTabs`) — lista única
 * compartida con `CajaSectionNav`, la barra de navegación que se muestra en
 * las páginas de detalle (`/caja/proveedores/[id]`, `/caja/asociados/[id]`,
 * `/caja/saldos/[id]`, `/caja/saldos/caja-fuerte`) para poder saltar
 * directo a otra sección sin pasar primero por `/caja` (que sin esto
 * siempre abre en "Movimientos", perdiendo la pestaña en la que se estaba).
 */
export type CajaSectionKey =
  | "movimientos"
  | "asociados"
  | "proveedores"
  | "garantias"
  | "facturacion"
  | "saldos"
  | "cheques";

/**
 * `href`: la sección es una página aparte, no un panel de `/caja` (Cheques
 * diferidos, v205): la pestaña navega a esa página. Solo admin, como Saldos.
 */
export const CAJA_SECTIONS: { key: CajaSectionKey; label: string; href?: string }[] = [
  { key: "movimientos", label: "Movimientos" },
  { key: "asociados", label: "Asociados" },
  { key: "proveedores", label: "Cuentas corrientes" },
  { key: "garantias", label: "Garantías" },
  { key: "facturacion", label: "Facturación" },
  { key: "saldos", label: "Saldos" },
  { key: "cheques", label: "Cheques", href: "/caja/cheques" },
];

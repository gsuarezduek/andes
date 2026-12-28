"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * `<Link>` que precarga la pantalla recién cuando el mouse o el dedo va hacia
 * él, no por estar a la vista (v301). Es para listas en pantallas que se
 * refrescan solas: con el `<Link>` común, cada refresco de `AutoRefresh` vuelve
 * a precargar todas las filas visibles (era más de un tercio de los pedidos al
 * servidor). En una pantalla sin refresco conviene el `<Link>` común: precarga
 * una sola vez y el toque responde al instante, también con mala señal.
 *
 * Al sacar el mouse vuelve a apagarse: si no, cada fila por la que se pasó
 * quedaría precargándose en todos los refrescos siguientes.
 */
export function IntentLink({
  onMouseEnter,
  onMouseLeave,
  onTouchStart,
  ...props
}: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [intent, setIntent] = useState(false);
  return (
    <Link
      {...props}
      prefetch={intent ? null : false}
      onMouseEnter={(e) => {
        setIntent(true);
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => {
        setIntent(false);
        onMouseLeave?.(e);
      }}
      onTouchStart={(e) => {
        setIntent(true);
        onTouchStart?.(e);
      }}
    />
  );
}

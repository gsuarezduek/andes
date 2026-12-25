import type { ReactNode } from "react";
import { HelpTip } from "./help-tip";

/**
 * Etiqueta de un sub-grupo dentro de un bloque más grande (`SectionHeading`)
 * — ej. "Alertas de service" y "Envío de actas" dentro de "Condiciones".
 * Un escalón por debajo de `SectionHeading`, uno por encima de un label de
 * campo suelto. `help` pone un `?` al lado con la explicación (v284).
 */
export function SubsectionTitle({
  children,
  description,
  help,
}: {
  children: ReactNode;
  description?: ReactNode;
  help?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-foreground/80">{children}</h3>
        {help ? <HelpTip>{help}</HelpTip> : null}
      </div>
      {description ? <p className="text-xs text-foreground/50">{description}</p> : null}
    </div>
  );
}

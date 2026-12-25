import type { ReactNode } from "react";
import { HelpTip } from "./help-tip";

/**
 * Encabezado de un bloque de contenido con entidad propia dentro de una
 * página (ej. "Condiciones", "Checklist", cada sección de Reportes) —
 * más peso que `SubsectionTitle` (sub-grupo dentro de un bloque) y que
 * `SectionTitle` (etiqueta chica sobre un listado tipo dashboard).
 *
 * `help` pone un `?` al lado del título con la explicación larga (v284):
 * preferirlo a `description` cuando el texto explica en vez de orientar.
 */
export function SectionHeading({
  children,
  description,
  help,
}: {
  children: ReactNode;
  description?: ReactNode;
  help?: ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-semibold">{children}</h2>
        {help ? <HelpTip>{help}</HelpTip> : null}
      </div>
      {description ? <p className="text-sm text-foreground/60">{description}</p> : null}
    </div>
  );
}

"use client";

/**
 * Selector visual de nivel de nafta en líneas/octavos (0..max). El máximo
 * depende del vehículo (`Vehicle.fuelLevels`, 4–16; default 8).
 */
export function FuelSelector({
  value,
  onChange,
  max = 8,
}: {
  value: number;
  onChange: (v: number) => void;
  max?: number;
}) {
  const step = 24 / max; // altura de las barras, para que el rango llene el alto
  return (
    <div className="flex flex-col gap-2">
      {/* Cada botón mide 44px de alto y se reparte el ancho, sin bajar de
          32px: con 8 líneas (el caso común) entran a 375px sin scroll (antes,
          44px fijos de ancho daban 428px y siempre scrolleaba, v290). Autos con
          muchas líneas (hasta 16) no entran: la fila scrollea. */}
      <div className="flex items-end gap-1 overflow-x-auto pb-1">
        {Array.from({ length: max + 1 }, (_, i) => {
          const active = i <= value;
          return (
            <button
              key={i}
              type="button"
              onClick={() => onChange(i)}
              aria-label={`${i}/${max}`}
              aria-pressed={i === value}
              className="flex h-11 min-w-8 flex-1 shrink-0 items-end justify-center"
            >
              <span
                className={`w-full rounded-md border transition-colors ${
                  i === value
                    ? "border-foreground ring-2 ring-foreground"
                    : "border-foreground/20"
                } ${active ? "bg-foreground/70" : "bg-transparent"}`}
                style={{ height: `${16 + i * step}px` }}
              />
            </button>
          );
        })}
      </div>
      <div className="flex justify-between text-xs text-foreground/60">
        <span>Vacío</span>
        <span className="font-semibold text-foreground">
          {value}/{max}
        </span>
        <span>Lleno</span>
      </div>
    </div>
  );
}

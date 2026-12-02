"use client";

import { useState } from "react";
import { CopyIcon } from "@/components/ui/icons";

/**
 * Datos para pagarle a una cuenta (`PaymentMethod.reference`: alias, CBU…),
 * tal como se cargaron en Configuración → Medios de pago, una línea por renglón
 * con su botón de copiar. En una línea "Alias: mdz.rent" copia solo lo que va
 * después de los dos puntos (lo que se pega en el banco).
 */
export function AccountReference({ reference, title }: { reference: string; title?: string }) {
  const lines = reference
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    <div className="rounded-lg bg-foreground/5 p-3 text-sm">
      {title && <p className="mb-1 text-xs font-medium text-foreground/50">{title}</p>}
      <ul className="flex flex-col gap-1">
        {lines.map((line, i) => (
          <ReferenceLine key={`${i}-${line}`} line={line} />
        ))}
      </ul>
    </div>
  );
}

function ReferenceLine({ line }: { line: string }) {
  const [copied, setCopied] = useState(false);
  const colon = line.indexOf(":");
  const value = colon >= 0 && line.slice(colon + 1).trim() ? line.slice(colon + 1).trim() : line;

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Sin permiso de portapapeles: el dato igual está a la vista.
    }
  }

  return (
    <li className="flex items-center justify-between gap-2">
      <span className="min-w-0 break-all text-foreground/80">{line}</span>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copiar ${value}`}
        className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-foreground/50 hover:bg-foreground/10 hover:text-foreground/80"
      >
        {copied ? "Copiado" : <CopyIcon className="size-4" />}
      </button>
    </li>
  );
}

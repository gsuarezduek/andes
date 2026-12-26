import { CheckIcon } from "@/components/ui/icons";
import type { EvidenceProgress } from "./logic";

/**
 * Estado de la subida de fotos y documentos, siempre a la vista en la línea
 * «Paso N de M» (v289): en el aeropuerto con mala señal, saber de un vistazo
 * si la evidencia ya está a salvo sin ir foto por foto.
 */
export function UploadChip({ progress, online }: { progress: EvidenceProgress; online: boolean }) {
  const { total, done, pending, failed } = progress;
  if (total === 0) return null;

  if (failed > 0) {
    return (
      <span role="status" className="whitespace-nowrap rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-medium text-red-600 dark:text-red-400">
        {failed === 1 ? "1 foto no subió" : `${failed} fotos no subieron`}
      </span>
    );
  }

  if (pending > 0) {
    const label = online ? `Subiendo ${done + 1} de ${total}` : `${pending} esperando señal`;
    return (
      <span
        role="status"
        className="flex flex-col gap-0.5 whitespace-nowrap rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400"
      >
        {label}
        <span aria-hidden="true" className="h-0.5 overflow-hidden rounded-full bg-amber-500/20">
          <span
            className="block h-full rounded-full bg-amber-500 transition-[width] duration-300"
            style={{ width: `${Math.round((done / total) * 100)}%` }}
          />
        </span>
      </span>
    );
  }

  return (
    <span
      role="status"
      // `key` = total: al sumar una foto y terminar de subir, el tilde se vuelve a dibujar.
      key={total}
      className="flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400"
    >
      <CheckIcon className="size-3" draw /> {total === 1 ? "1 subida" : `${total} subidas`}
    </span>
  );
}

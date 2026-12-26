import { CheckIcon } from "./icons";

/** Banner "Guardado ✓" tras un submit exitoso (patrón `?saved=1` + redirect). */
export function SavedBanner({ show, label = "Guardado." }: { show: boolean; label?: string }) {
  if (!show) return null;
  return (
    <p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
      <CheckIcon className="size-4 shrink-0" draw />
      {label}
    </p>
  );
}

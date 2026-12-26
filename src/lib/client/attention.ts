/**
 * Llamar la atención sobre un elemento (v287): lo lleva al centro de la
 * pantalla, lo sacude, lo marca con un anillo un momento, pone el foco en su
 * primer campo y vibra (solo Android: iOS no expone la vibración a la web).
 *
 * Pensado para «Siguiente» con algo obligatorio sin completar: en el celular
 * el campo que falta suele quedar fuera de la pantalla.
 */
const RING_MS = 1600;

function reducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/** Sacude el elemento; si ya se estaba sacudiendo, vuelve a empezar. */
export function shake(el: Element) {
  el.classList.remove("andes-shake");
  // Forzar un reflow para que el navegador reinicie la animación.
  void (el as HTMLElement).offsetWidth;
  el.classList.add("andes-shake");
  el.addEventListener("animationend", () => el.classList.remove("andes-shake"), { once: true });
}

export function vibrate(pattern: number | number[] = [30, 40, 30]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Algunos navegadores tiran si la página no tuvo interacción: no importa.
  }
}

export function flagAttention(el: Element) {
  el.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
  shake(el);
  el.classList.add("andes-attention");
  window.setTimeout(() => el.classList.remove("andes-attention"), RING_MS);
  const focusable = el.matches("input, select, textarea")
    ? (el as HTMLElement)
    : el.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea");
  // Sin scroll propio: ya lo centró `scrollIntoView` (si no, salta de golpe).
  focusable?.focus({ preventScroll: true });
  vibrate();
}

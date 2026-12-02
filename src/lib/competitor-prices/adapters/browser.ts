import "server-only";
import { chromium, type Page } from "playwright";

/**
 * Ciclo de vida del browser compartido entre adaptadores reales (mirror del
 * lanzar/cerrar contexto de un `BookingSource`). `--no-sandbox` hace falta
 * para correr Chromium como root en el contenedor de Railway; no afecta el
 * uso local. Cierra siempre, incluso si el adaptador tira una excepción —
 * el motor (`engine.ts`) ya tolera errores por ítem, pero un browser sin
 * cerrar se acumula entre corridas.
 */
export async function withBrowserPage<T>(signal: AbortSignal | undefined, fn: (page: Page) => Promise<T>): Promise<T> {
  if (signal?.aborted) throw new Error("búsqueda cancelada");
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
  // Timeout del motor: cerrar el navegador corta la búsqueda en curso (sus
  // operaciones pendientes fallan al toque) y no deja un Chromium huérfano
  // consumiendo memoria en el contenedor.
  const onAbort = () => void browser.close().catch(() => {});
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    return await fn(page);
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await browser.close().catch(() => {});
  }
}

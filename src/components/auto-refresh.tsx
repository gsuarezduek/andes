"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** Atributo que marca algo escrito a medias que una recarga borraría (ver abajo). */
export const HOLD_REFRESH_ATTR = "data-hold-refresh";

/**
 * Refresca los datos del server component actual cada `intervalMs` — Andes
 * no usa WebSockets en ningún lado, esto es "recarga de página" (el patrón
 * de siempre) automatizada en vez de manual. Se pausa con la pestaña en
 * background (`visibilitychange`) para no gastar requests de más.
 *
 * Después de un deploy, `router.refresh()` recibe datos de otra versión y Next
 * recarga la página entera (protección contra "version skew"), lo que borra lo
 * que se estaba escribiendo. Por eso, mientras haya en pantalla un elemento con
 * `data-hold-refresh` (un mensaje a medio escribir), antes de refrescar se
 * compara la versión desplegada (`/api/build-id`) con la que renderizó esta
 * página (`buildId`): si cambió o no se pudo saber, se saltea el refresco hasta
 * que no quede nada escrito. Sin `buildId`, mientras haya algo escrito no se
 * refresca.
 */
export function AutoRefresh({ intervalMs, buildId }: { intervalMs: number; buildId?: string | null }) {
  const router = useRouter();
  const routerRef = useRef(router);

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useEffect(() => {
    let checking = false;
    const tick = async () => {
      if (document.visibilityState !== "visible" || checking) return;
      if (!document.querySelector(`[${HOLD_REFRESH_ATTR}]`)) {
        routerRef.current.refresh();
        return;
      }
      if (!buildId) return;
      checking = true;
      try {
        const res = await fetch("/api/build-id", { cache: "no-store" });
        const data = res.ok ? ((await res.json()) as { buildId?: string | null }) : null;
        if (data?.buildId === buildId) routerRef.current.refresh();
      } catch {
        // Sin red o servidor reiniciando: mejor no refrescar.
      } finally {
        checking = false;
      }
    };
    const interval = window.setInterval(tick, intervalMs);
    return () => window.clearInterval(interval);
  }, [intervalMs, buildId]);

  return null;
}

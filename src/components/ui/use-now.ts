"use client";

import { useEffect, useState } from "react";

/**
 * "Ahora" que se actualiza solo cada `intervalMs` (por defecto, un minuto),
 * para lo que cambia con el paso del tiempo en una pantalla que queda abierta
 * (ej. el color del arqueo, v186). Arranca con la hora del servidor
 * (`initialNow`, en ms) para que el primer render coincida y no haya
 * diferencias de hidratación.
 */
export function useNow(initialNow: number, intervalMs = 60_000): Date {
  const [now, setNow] = useState(initialNow);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return new Date(now);
}

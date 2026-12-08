/**
 * Qué puede borrar un agente (v168): solo lo que cargó su mismo token, poco
 * después de cargarlo y si nadie del equipo lo tocó. Pura, para testearla sin
 * base. Lo facturado y las garantías resueltas los frena además
 * `assertMovementDeletable`, igual que en Caja.
 */

/** Ventana para que un agente deshaga lo que cargó; después, se borra desde Caja. */
export const AGENT_DELETE_WINDOW_HOURS = 24;

export type AgentDeleteCandidate = {
  apiTokenId: string | null;
  deletedAt: Date | null;
  /** Cuándo se cargó de verdad (`recordedAt` si tenía una fecha anterior, si no `createdAt`). */
  loadedAt: Date;
  /** Ediciones hechas por personas después de cargarlo. */
  humanEdits: number;
};

/** Por qué no puede borrarlo, o null si puede. */
export function agentDeleteBlocker(m: AgentDeleteCandidate, tokenId: string, now = new Date()): string | null {
  if (m.apiTokenId !== tokenId) return "No hay ningún movimiento con ese id que hayas cargado vos.";
  if (m.deletedAt) return "Ese movimiento ya estaba eliminado.";
  if (now.getTime() - m.loadedAt.getTime() > AGENT_DELETE_WINDOW_HOURS * 3_600_000) {
    return `Pasaron más de ${AGENT_DELETE_WINDOW_HOURS} h desde que se cargó: pedile a alguien del equipo que lo elimine desde Caja.`;
  }
  if (m.humanEdits > 0) return "Alguien del equipo ya lo editó: eliminalo desde Caja.";
  return null;
}

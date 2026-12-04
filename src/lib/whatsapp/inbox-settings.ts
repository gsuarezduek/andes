/** Config del inbox (pestaña "Bandeja"): lectura y validación, sin `server-only`. */
export type InboxSettings = {
  classifyEnabled: boolean;
  autoReadCourtesy: boolean;
  alertWords: string[];
  slaMinutes: number;
  businessOpenHour: number;
  businessCloseHour: number;
  inquiryFollowUpHours: number;
};

export function inboxSettings(config: Omit<InboxSettings, "alertWords"> & { alertWords: unknown }): InboxSettings {
  return {
    classifyEnabled: config.classifyEnabled,
    autoReadCourtesy: config.autoReadCourtesy,
    alertWords: Array.isArray(config.alertWords) ? config.alertWords.filter((w) => typeof w === "string") : [],
    slaMinutes: config.slaMinutes,
    businessOpenHour: config.businessOpenHour,
    businessCloseHour: config.businessCloseHour,
    inquiryFollowUpHours: config.inquiryFollowUpHours,
  };
}

const int = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v)) || min));

/** Solo campos conocidos y dentro de rango; el cierre siempre después de la apertura. */
export function cleanInboxPatch(current: InboxSettings, patch: Partial<InboxSettings>): InboxSettings {
  const next = { ...current, ...patch };
  const businessOpenHour = int(next.businessOpenHour, 0, 23);
  return {
    classifyEnabled: Boolean(next.classifyEnabled),
    autoReadCourtesy: Boolean(next.autoReadCourtesy),
    alertWords: [...new Set(next.alertWords.map((w) => String(w).trim().slice(0, 60)).filter(Boolean))].slice(0, 50),
    slaMinutes: int(next.slaMinutes, 5, 1440),
    businessOpenHour,
    businessCloseHour: int(next.businessCloseHour, businessOpenHour + 1, 24),
    inquiryFollowUpHours: int(next.inquiryFollowUpHours, 1, 720),
  };
}

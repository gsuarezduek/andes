/**
 * Jurisdicciones de multas de tránsito de Mendoza (v251). Relevadas el
 * 2026-12-17: Ciudad de Mendoza y Guaymallén (v252) se consultan solas
 * (consultas públicas sin captcha). Provincia y Godoy Cruz tienen reCAPTCHA:
 * las revisa un empleado una vez por mes desde Vehículos → Multas. Las demás
 * no tienen consulta online conocida (WhatsApp o teléfono del juzgado).
 */

export type FineCheckMode = "auto" | "portal" | "contact";

export type FineJurisdiction = {
  key: string;
  label: string;
  mode: FineCheckMode;
  /** Portal de consulta (mode auto/portal). */
  url?: string;
  /** Cómo consultar: qué elegir en el portal o a quién escribir. */
  hint: string;
  /** Entra en la revisión mensual. "Otra" solo sirve para cargar a mano. */
  monthly: boolean;
};

export const FINE_JURISDICTIONS: FineJurisdiction[] = [
  {
    key: "provincia",
    label: "Provincia (Policía Vial)",
    mode: "portal",
    url: "https://sistemas.seguridad.mendoza.gov.ar/webvialcaminera/servlet/com.pagosdeuda.wpdeudaonline",
    hint: "Rutas, accesos y controles policiales. Elegí «N° de dominio», poné la patente y resolvé el captcha. Probá también «N° de documento» con el CUIT de la empresa: si lo acepta, trae toda la flota de una vez.",
    monthly: true,
  },
  {
    key: "ciudad",
    label: "Ciudad de Mendoza",
    mode: "auto",
    url: "https://apex.ciudaddemendoza.gov.ar/apex/produccion/f?p=204:4000",
    hint: "Se consulta sola el primer día de cada mes, patente por patente.",
    monthly: true,
  },
  {
    key: "godoy_cruz",
    label: "Godoy Cruz",
    mode: "portal",
    url: "https://webapps.godoycruz.gob.ar/deuda/servlet/com.deuda.index",
    hint: "Autogestión de deuda municipal: elegí la consulta por dominio y resolvé el captcha.",
    monthly: true,
  },
  {
    key: "las_heras",
    label: "Las Heras",
    mode: "contact",
    url: "https://wa.me/5492617529507",
    hint: "Sin consulta online. Juzgado vial por WhatsApp: 261 7529507 (mandá la lista de patentes).",
    monthly: true,
  },
  {
    key: "guaymallen",
    label: "Guaymallén",
    mode: "auto",
    url: "https://ventanillaunica.guaymallen.gob.ar/multas",
    hint: "Se consulta sola el primer día de cada mes, patente por patente (Ventanilla Única del municipio).",
    monthly: true,
  },
  {
    key: "maipu",
    label: "Maipú",
    mode: "contact",
    url: "https://wa.me/5492617166625",
    hint: "Sin consulta online. Juzgado vial por WhatsApp: 261 7166625.",
    monthly: true,
  },
  {
    key: "lujan",
    label: "Luján de Cuyo",
    mode: "contact",
    hint: "Sin consulta online conocida: consultar en el municipio.",
    monthly: true,
  },
  {
    key: "otra",
    label: "Otra jurisdicción",
    mode: "contact",
    hint: "Para cargar a mano una multa de otro lado (otra provincia, ruta nacional…).",
    monthly: false,
  },
];

export const MONTHLY_JURISDICTIONS = FINE_JURISDICTIONS.filter((j) => j.monthly);

/** Las que Andes consulta solo (cada una tiene su cliente en `server.ts`). */
export const AUTO_JURISDICTION_KEYS = ["ciudad", "guaymallen"] as const;
export type AutoJurisdictionKey = (typeof AUTO_JURISDICTION_KEYS)[number];

export function isAutoJurisdiction(key: string): key is AutoJurisdictionKey {
  return (AUTO_JURISDICTION_KEYS as readonly string[]).includes(key);
}

export function jurisdictionLabel(key: string): string {
  return FINE_JURISDICTIONS.find((j) => j.key === key)?.label ?? key;
}

export function isFineJurisdiction(key: string): boolean {
  return FINE_JURISDICTIONS.some((j) => j.key === key);
}

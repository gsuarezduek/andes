/**
 * Textos fijos de la confirmación de reserva (PDF que el empleado le manda al
 * cliente por WhatsApp), en español, portugués e inglés. Los datos de la
 * reserva (nombres, lugares, montos, fechas) se imprimen igual en los tres.
 *
 * El portugués existe solo acá: no es un idioma de `Rental.language`, se
 * elige al descargar y no se guarda.
 *
 * Nunca agregar acá: notas internas, cargos por devolución fuera de horario,
 * excepciones a la garantía con tarjeta ni datos bancarios (CBU/alias).
 */

import type { RentalStatus } from "@prisma/client";

export const CONFIRMATION_LOCALES = ["es", "pt", "en"] as const;
export type ConfirmationLocale = (typeof CONFIRMATION_LOCALES)[number];

export const confirmationLocaleLabels: Record<ConfirmationLocale, string> = {
  es: "Español",
  pt: "Português",
  en: "English",
};

export function isConfirmationLocale(v: unknown): v is ConfirmationLocale {
  return typeof v === "string" && (CONFIRMATION_LOCALES as readonly string[]).includes(v);
}

/** Contacto que figura en la confirmación (dato fijo, igual en los tres idiomas). */
export const CONFIRMATION_CONTACT = {
  whatsapp: "+54 9 261 230-6787",
  web: "mdzrentacar.com",
} as const;

export type ConfirmationDictionary = {
  title: string;
  bookingNo: string;
  status: string;
  statusLabels: Record<Exclude<RentalStatus, "reserved"> | "confirmed" | "pending", string>;
  createdAt: string;
  client: string;
  vehicle: string;
  pickup: string;
  dropoff: string;
  days: string;
  daysValue: (n: number) => string;
  /** Sufijo de la hora ("16:00 hs"); vacío si el idioma no lo usa. */
  timeSuffix: string;
  /** Locale de Intl para el nombre del día de la semana. */
  weekdayLocale: string;
  pricesTitle: string;
  rentalLine: (days: number, rate: string) => string;
  kmPacksLine: (packs: number, km: number) => string;
  extensionLine: (days: number) => string;
  earlyPickupLine: string;
  /** Etiqueta de los extras cuando no tienen descripción cargada. */
  extras: string;
  /** Descuento acordado (v248): «Descuento (Transferencia, 5 %)». */
  discountLine: (detail: string | null) => string;
  total: string;
  paid: string;
  balance: string;
  vatIncluded: string;
  bringTitle: string;
  bringItems: string[];
  contactTitle: string;
  hours: string;
  footer: string;
  /** Texto que acompaña al PDF cuando se manda por WhatsApp. */
  whatsappCaption: (number: string) => string;
  /** v237: el link propio al PDF, por si el adjunto no le llega al cliente. */
  whatsappLink: (url: string, days: number) => string;
  /** v276: los datos de la reserva en dólares, como texto por WhatsApp. */
  usdIntro: (name: string, number: string) => string;
  usdPaidInFull: string;
  /** Aclaración del final: el dólar usado y que en pesos vale el del día del pago. */
  usdNote: (rate: string) => string;
};

/** Días que el link propio al comprobante mandado por WhatsApp sigue abierto sin sesión (v237, decisión del dueño). */
export const CONFIRMATION_LINK_DAYS = 30;

const es: ConfirmationDictionary = {
  title: "Confirmación de reserva",
  bookingNo: "Reserva N.º",
  status: "Estado",
  statusLabels: {
    confirmed: "CONFIRMADA",
    pending: "PENDIENTE DE CONFIRMACIÓN",
    active: "EN CURSO",
    finished: "FINALIZADA",
    cancelled: "CANCELADA",
    out_of_service: "CANCELADA",
  },
  createdAt: "Fecha de reserva",
  client: "Cliente",
  vehicle: "Vehículo",
  pickup: "Retiro",
  dropoff: "Devolución",
  days: "Días",
  daysValue: (n) => (n === 1 ? "1 día" : `${n} días`),
  timeSuffix: "hs",
  weekdayLocale: "es-AR",
  pricesTitle: "Detalle de precios",
  rentalLine: (days, rate) => `Alquiler: ${days} ${days === 1 ? "día" : "días"} × ${rate}`,
  kmPacksLine: (packs, km) => `Km adicionales: ${packs} × ${km} km`,
  extras: "Extras",
  discountLine: (detail) => (detail ? `Descuento (${detail})` : "Descuento"),
  extensionLine: (days) => `Extensión (+${days} ${days === 1 ? "día" : "días"})`,
  earlyPickupLine: "Retiro anticipado",
  total: "Total",
  paid: "Pagado",
  balance: "Saldo pendiente",
  vatIncluded: "Precios con IVA incluido.",
  bringTitle: "Qué traer al retirar",
  bringItems: [
    "Licencia de conducir vigente (aceptamos licencias extranjeras).",
    "DNI o pasaporte.",
    "Tarjeta de crédito a nombre del titular para la garantía.",
  ],
  contactTitle: "Contacto",
  hours: "Atención de 9 a 20 hs",
  footer: "MDZ Rent a Car · Alquiler de autos en Mendoza desde 2003 · ¡Gracias por elegirnos!",
  whatsappCaption: (n) => `Te enviamos el comprobante de tu reserva N.º ${n}. ¡Gracias por elegirnos!`,
  whatsappLink: (url, days) => `Si no ves el archivo, podés descargarlo acá (disponible ${days} días): ${url}`,
  usdIntro: (name, n) => `¡Hola${name ? ` ${name}` : ""}! Te paso los datos de tu reserva N.º ${n} en dólares:`,
  usdPaidInFull: "Ya está todo pago. ¡Gracias!",
  usdNote: (rate) =>
    `💱 Los valores en dólares son con la cotización de hoy (${rate} por dólar). Si pagás en pesos, se toma la cotización del día en que pagues.`,
};

const pt: ConfirmationDictionary = {
  title: "Confirmação de reserva",
  bookingNo: "Reserva N.º",
  status: "Status",
  statusLabels: {
    confirmed: "CONFIRMADA",
    pending: "PENDENTE DE CONFIRMAÇÃO",
    active: "EM ANDAMENTO",
    finished: "FINALIZADA",
    cancelled: "CANCELADA",
    out_of_service: "CANCELADA",
  },
  createdAt: "Data da reserva",
  client: "Cliente",
  vehicle: "Veículo",
  pickup: "Retirada",
  dropoff: "Devolução",
  days: "Dias",
  daysValue: (n) => (n === 1 ? "1 dia" : `${n} dias`),
  timeSuffix: "h",
  weekdayLocale: "pt-BR",
  pricesTitle: "Detalhamento de preços",
  rentalLine: (days, rate) => `Aluguel: ${days} ${days === 1 ? "dia" : "dias"} × ${rate}`,
  kmPacksLine: (packs, km) => `Km adicionais: ${packs} × ${km} km`,
  extras: "Extras",
  discountLine: (detail) => (detail ? `Desconto (${detail})` : "Desconto"),
  extensionLine: (days) => `Prorrogação (+${days} ${days === 1 ? "dia" : "dias"})`,
  earlyPickupLine: "Retirada antecipada",
  total: "Total",
  paid: "Pago",
  balance: "Saldo pendente",
  vatIncluded: "Preços com impostos (IVA) incluídos.",
  bringTitle: "O que trazer na retirada",
  bringItems: [
    "Carteira de motorista válida (aceitamos carteiras estrangeiras).",
    "Documento de identidade (RG) ou passaporte.",
    "Cartão de crédito em nome do titular para a garantia.",
  ],
  contactTitle: "Contato",
  hours: "Atendimento das 9h às 20h",
  footer: "MDZ Rent a Car · Aluguel de carros em Mendoza desde 2003 · Obrigado por nos escolher!",
  whatsappCaption: (n) => `Segue o comprovante da sua reserva N.º ${n}. Obrigado por nos escolher!`,
  whatsappLink: (url, days) => `Se não conseguir ver o arquivo, baixe aqui (disponível por ${days} dias): ${url}`,
  usdIntro: (name, n) => `Olá${name ? `, ${name}` : ""}! Seguem os dados da sua reserva N.º ${n} em dólares:`,
  usdPaidInFull: "Está tudo pago. Obrigado!",
  usdNote: (rate) =>
    `💱 Os valores em dólares usam a cotação de hoje (${rate} por dólar). Se pagar em pesos, vale a cotação do dia do pagamento.`,
};

const en: ConfirmationDictionary = {
  title: "Booking confirmation",
  bookingNo: "Booking No.",
  status: "Status",
  statusLabels: {
    confirmed: "CONFIRMED",
    pending: "PENDING CONFIRMATION",
    active: "IN PROGRESS",
    finished: "COMPLETED",
    cancelled: "CANCELLED",
    out_of_service: "CANCELLED",
  },
  createdAt: "Booking date",
  client: "Customer",
  vehicle: "Vehicle",
  pickup: "Pick-up",
  dropoff: "Drop-off",
  days: "Days",
  daysValue: (n) => (n === 1 ? "1 day" : `${n} days`),
  timeSuffix: "",
  weekdayLocale: "en-US",
  pricesTitle: "Price details",
  rentalLine: (days, rate) => `Rental: ${days} ${days === 1 ? "day" : "days"} × ${rate}`,
  kmPacksLine: (packs, km) => `Additional km: ${packs} × ${km} km`,
  extras: "Extras",
  discountLine: (detail) => (detail ? `Discount (${detail})` : "Discount"),
  extensionLine: (days) => `Extension (+${days} ${days === 1 ? "day" : "days"})`,
  earlyPickupLine: "Early pick-up",
  total: "Total",
  paid: "Paid",
  balance: "Balance due",
  vatIncluded: "Prices include VAT.",
  bringTitle: "What to bring at pick-up",
  bringItems: [
    "Valid driver's license (foreign licenses accepted).",
    "ID card or passport.",
    "Credit card in the main driver's name for the security deposit.",
  ],
  contactTitle: "Contact",
  hours: "Open from 9:00 to 20:00",
  footer: "MDZ Rent a Car · Car rental in Mendoza since 2003 · Thank you for choosing us!",
  whatsappCaption: (n) => `Here is the confirmation of your booking No. ${n}. Thank you for choosing us!`,
  whatsappLink: (url, days) => `If you can't see the file, download it here (available for ${days} days): ${url}`,
  usdIntro: (name, n) => `Hi${name ? ` ${name}` : ""}! Here are the details of your booking No. ${n} in US dollars:`,
  usdPaidInFull: "Everything is paid. Thank you!",
  usdNote: (rate) =>
    `💱 US dollar amounts use today's exchange rate (${rate} per dollar). If you pay in Argentine pesos, the rate on the day you pay applies.`,
};

const DICTIONARIES: Record<ConfirmationLocale, ConfirmationDictionary> = { es, pt, en };

export function getConfirmationDictionary(locale: ConfirmationLocale): ConfirmationDictionary {
  return DICTIONARIES[locale];
}

/**
 * Idioma sugerido para mandar la confirmación por WhatsApp: portugués si el
 * teléfono es de Brasil (+55) o Portugal (+351); si no, el de la reserva.
 * Solo preselecciona: el empleado lo cambia antes de enviar.
 */
export function suggestedConfirmationLocale(rentalLanguage: "es" | "en", phoneE164: string | null): ConfirmationLocale {
  const digits = (phoneE164 ?? "").replace(/\D/g, "");
  if (digits.startsWith("55") || digits.startsWith("351")) return "pt";
  return rentalLanguage;
}

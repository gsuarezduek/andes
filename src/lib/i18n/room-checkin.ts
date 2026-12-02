/**
 * Textos de cara al huésped de la ficha de ingreso de una habitación
 * (pantalla de firma, PDF y email), en español e inglés. Aparte de
 * `dictionaries.ts` para no mezclarlos con los del acta de autos.
 *
 * ⚠️ `legal` es el texto original del sistema de las condiciones de
 * hospedaje: rige mientras no se guardó ninguna versión en Configuración →
 * Contrato → Habitaciones, y es el que firman las fichas con
 * `contractVersionId` null. Una vez que haya fichas firmadas con él, **no se
 * edita más** (cambiaría el PDF regenerado de esas fichas): las condiciones
 * nuevas se cargan como versión desde Configuración.
 */

import type { Locale } from "./config";

export type RoomCheckInDictionary = {
  title: string;
  /** "{legalName}", "{cuit}" y "{company}" se reemplazan al imprimir. */
  parties: string;
  place: string;
  date: string;
  guestTitle: string;
  guestName: string;
  doc: string;
  nationality: string;
  address: string;
  country: string;
  phone: string;
  email: string;
  emergencyContact: string;
  stayTitle: string;
  arrival: string;
  departure: string;
  nights: string;
  card: string;
  cardEnding: string;
  moneyTitle: string;
  total: string;
  paid: string;
  balance: string;
  guarantee: string;
  inventoryTitle: string;
  inventoryOk: string;
  inventoryMissing: string;
  inventoryNotes: string;
  signatureTitle: string;
  signerName: string;
  registeredBy: string;
  acceptConditions: string;
  legal: { title: string; paragraphs: string[] };
  emailSubject: string;
  emailBody: string;
};

const es: RoomCheckInDictionary = {
  title: "Ficha de ingreso",
  parties: "Entre {legalName}, CUIT {cuit}, en adelante \"{company}\", y el huésped que se detalla a continuación.",
  place: "Lugar",
  date: "Fecha",
  guestTitle: "Huésped",
  guestName: "Nombre y apellido",
  doc: "DNI / Pasaporte",
  nationality: "Nacionalidad",
  address: "Domicilio real",
  country: "País",
  phone: "Tel.",
  email: "Mail",
  emergencyContact: "Contacto de emergencia",
  stayTitle: "Estadía",
  arrival: "Llegada",
  departure: "Salida",
  nights: "Noches",
  card: "Tarjeta en garantía",
  cardEnding: "terminada en",
  moneyTitle: "Pago",
  total: "Total a pagar",
  paid: "Paga",
  balance: "Saldo",
  guarantee: "Garantía",
  inventoryTitle: "Se entrega con",
  inventoryOk: "OK",
  inventoryMissing: "Falta",
  inventoryNotes: "Notas",
  signatureTitle: "Firma del huésped",
  signerName: "Aclaración",
  registeredBy: "Registró",
  acceptConditions: "Leí y acepto las condiciones de hospedaje y el inventario de esta ficha.",
  legal: {
    title: "Condiciones de hospedaje",
    paragraphs: [
      "Al firmar este documento el huésped y sus acompañantes aceptan las Normas y Reglamento Interno de nuestra casa, el respeto a las horas de descanso y los ruidos molestos. Así también queda conforme con el precio de los servicios de hospedaje indicados aquí mismo.",
      "No nos hacemos responsables por pérdida de objetos dentro de las habitaciones o en los espacios comunes.",
      "Al momento de su registro requerimos una tarjeta de crédito. Al firmar este registro el huésped acepta que la responsabilidad no es renunciable y con su firma quedamos debidamente autorizados a utilizar la tarjeta de crédito que dio en garantía al momento de su llegada para el pago de la cuenta total en caso de salida anticipada y cargos de último momento, como así también faltantes del inmueble y roturas de las instalaciones.",
      "El huésped declara que ha leído y entendido el contrato de prestación de servicios de hospedaje que figura en este documento y está totalmente de acuerdo con el mismo, por lo cual firma en conformidad.",
    ],
  },
  emailSubject: "Tu ficha de ingreso — MDZ Rent a Car",
  emailBody: "Gracias por hospedarte con nosotros. Te enviamos la ficha de ingreso que firmaste.",
};

const en: RoomCheckInDictionary = {
  title: "Check-in form",
  parties: "Between {legalName}, CUIT {cuit}, hereinafter \"{company}\", and the guest detailed below.",
  place: "Place",
  date: "Date",
  guestTitle: "Guest",
  guestName: "Full name",
  doc: "ID / Passport",
  nationality: "Nationality",
  address: "Home address",
  country: "Country",
  phone: "Phone",
  email: "Email",
  emergencyContact: "Emergency contact",
  stayTitle: "Stay",
  arrival: "Arrival",
  departure: "Departure",
  nights: "Nights",
  card: "Credit card on file",
  cardEnding: "ending in",
  moneyTitle: "Payment",
  total: "Total due",
  paid: "Paid",
  balance: "Balance",
  guarantee: "Security deposit",
  inventoryTitle: "Provided with the room",
  inventoryOk: "OK",
  inventoryMissing: "Missing",
  inventoryNotes: "Notes",
  signatureTitle: "Guest signature",
  signerName: "Full name",
  registeredBy: "Registered by",
  acceptConditions: "I have read and accept the lodging terms and the inventory in this form.",
  legal: {
    title: "Lodging terms",
    paragraphs: [
      "By signing this document, the guest and their companions accept the House Rules and Internal Regulations, including respect for quiet hours and avoiding disturbing noise. The guest also agrees to the price of the lodging services stated herein.",
      "We are not responsible for the loss of belongings inside the rooms or in common areas.",
      "A credit card is required at check-in. By signing this registration, the guest accepts that this responsibility cannot be waived and authorizes us to charge the credit card provided as a guarantee upon arrival for the full account in case of early departure and last-minute charges, as well as for items missing from the property and damage to the facilities.",
      "The guest declares that they have read and understood the contract for the provision of lodging services set out in this document, fully agree with it, and sign in agreement.",
    ],
  },
  emailSubject: "Your check-in form — MDZ Rent a Car",
  emailBody: "Thank you for staying with us. Attached is the check-in form you signed.",
};

const dictionaries: Record<Locale, RoomCheckInDictionary> = { es, en };

export function roomCheckInDictionary(locale: Locale): RoomCheckInDictionary {
  return dictionaries[locale];
}

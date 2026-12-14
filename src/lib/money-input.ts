/**
 * Monto tipeado con separador de miles (v213): el campo muestra «150.000,50»
 * mientras el estado guarda el valor canónico «150000.50», que entienden
 * `parseDecimal` y el servidor. Puro, sin directiva: lo usa el cliente y se
 * testea solo.
 *
 * Regla de tipeo: el punto siempre es de miles (lo pone el campo solo),
 * salvo que se tipee al final y todavía no haya coma: ahí pasa a ser la coma
 * decimal (teclados que solo tienen punto). La coma es la decimal, con hasta
 * dos decimales.
 */

const MAX_DECIMALS = 2;

/** Lo que se ve en el campo → valor canónico («150000.5», «150000.» mientras se tipea la coma). */
export function amountDisplayToCanonical(display: string): string {
  let s = display.replace(/\s|\$/g, "");
  if (s.endsWith(".") && !s.includes(",")) s = `${s.slice(0, -1)},`;
  s = s.replace(/\./g, "");
  const commaAt = s.indexOf(",");
  const intPart = (commaAt === -1 ? s : s.slice(0, commaAt)).replace(/\D/g, "");
  if (commaAt === -1) return stripLeadingZeros(intPart);
  const decPart = s.slice(commaAt + 1).replace(/\D/g, "").slice(0, MAX_DECIMALS);
  return `${stripLeadingZeros(intPart) || "0"}.${decPart}`;
}

/** Valor canónico → lo que se ve («150000.5» → «150.000,5»). Acepta también coma decimal. */
export function amountCanonicalToDisplay(canonical: string): string {
  const s = canonical.trim().replace(",", ".");
  if (s === "") return "";
  const dotAt = s.indexOf(".");
  const intPart = (dotAt === -1 ? s : s.slice(0, dotAt)).replace(/\D/g, "");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (dotAt === -1) return grouped;
  const decPart = s.slice(dotAt + 1).replace(/\D/g, "").slice(0, MAX_DECIMALS);
  return `${grouped || "0"},${decPart}`;
}

function stripLeadingZeros(digits: string): string {
  return digits.replace(/^0+(?=\d)/, "");
}

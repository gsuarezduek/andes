/**
 * Compara un comprobante de pago leído por la IA con la reserva del chat y
 * arma la respuesta sugerida para el cliente (v175). Puro y testeado: nada de
 * esto registra un pago ni cambia la reserva.
 */
import { formatArs } from "@/lib/contract";
import { mendozaHour } from "@/lib/whatsapp/bot/schedule";
import { formatDateInput } from "@/lib/datetime";
import { keyToDate } from "@/lib/rooms/dates";
import { receiptAmount, receiptMoment, type ReceiptCheck, type ReceiptData } from "@/lib/whatsapp/attachments/analysis";

/** Lo que se espera cobrar de la reserva del chat. */
export type ReceiptExpectation = {
  total: number | null;
  /** Saldo pendiente (total − seña − pagos). */
  balance: number | null;
  /** % de seña configurado en Bot → Etiquetas; null = no se compara contra la seña. */
  depositPercent: number | null;
};

/** Cuenta propia de la empresa: nombre y referencia (CBU, CVU, alias, titular) de Configuración → Medios de pago. */
export type OwnAccount = { name: string; reference: string | null };

const DAY_MS = 86_400_000;
/** Un comprobante de hace más de esto no es el pago que se espera ahora. */
export const RECEIPT_MAX_AGE_DAYS = 7;

/** Margen para dar el monto por igual: redondeos y comisiones chicas. */
function amountMatches(amount: number, expected: number): boolean {
  return Math.abs(amount - expected) <= Math.max(expected * 0.01, 500);
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const NAME_STOPWORDS = new Set(["srl", "sa", "sas", "de", "del", "la", "las", "los", "el", "y", "cuenta", "banco"]);

function nameTokens(s: string): string[] {
  return normalize(s)
    .split(" ")
    .map((t) => t.replace(/\./g, ""))
    .filter((t) => t.length >= 3 && !NAME_STOPWORDS.has(t) && !/^\d+$/.test(t));
}

/** CBU/CVU (22 dígitos) y alias (palabras separadas por puntos) que aparecen en un texto. Un mail no es un alias. */
function accountIds(s: string): { numbers: string[]; aliases: string[] } {
  const numbers = (s.match(/\d[\d\s-]{20,}\d/g) ?? []).map((n) => n.replace(/\D/g, "")).filter((n) => n.length === 22);
  const aliases = (normalize(s.replace(/\S+@\S+/g, " ")).match(/\b[a-z0-9]+(?:\.[a-z0-9]+){1,}\b/g) ?? []).filter((a) =>
    /[a-z]/.test(a),
  );
  return { numbers, aliases };
}

/**
 * ¿El destinatario es una cuenta propia? Sí con un CBU, alias, últimos dígitos
 * o nombre de titular que coincide. "No" solo cuando hay con qué comparar: el
 * comprobante trae un CBU y todas las cuentas que reciben transferencias tienen
 * su CBU cargado (o lo mismo con el alias). Un CBU contra cuentas que solo
 * tienen alias, o un nombre que no coincide, no alcanzan para decir que no
 * (v179). null = no se pudo comparar.
 */
export function payeeIsOwn(receipt: ReceiptData, accounts: OwnAccount[]): boolean | null {
  const payee = [receipt.payeeName, receipt.payeeAccount].filter(Boolean).join(" ");
  if (!payee) return null;
  const known = accounts.map((a) => `${a.name} ${a.reference ?? ""}`).filter((k) => k.trim());
  if (known.length === 0) return null;
  const ids = accountIds(payee);
  const payeeNames = receipt.payeeName ? nameTokens(receipt.payeeName) : [];
  // Últimos dígitos de un CBU tapado ("***4567").
  const digits = receipt.payeeAccount?.replace(/\D/g, "") ?? "";
  const tail = digits.length >= 4 && digits.length < 22 ? digits : null;
  const own = known.map((k) => ({ ...accountIds(k), names: new Set(nameTokens(k)) }));
  for (const o of own) {
    if (ids.numbers.some((n) => o.numbers.includes(n))) return true;
    if (ids.aliases.some((a) => o.aliases.includes(a))) return true;
    if (tail && o.numbers.some((n) => n.endsWith(tail))) return true;
    const hits = payeeNames.filter((t) => o.names.has(t)).length;
    if (payeeNames.length > 0 && (hits >= 2 || hits === payeeNames.length)) return true;
  }
  const receiving = own.filter((o) => o.numbers.length > 0 || o.aliases.length > 0);
  if (receiving.length === 0) return null;
  const byNumber = (ids.numbers.length > 0 || tail != null) && receiving.every((o) => o.numbers.length > 0);
  const byAlias = ids.aliases.length > 0 && receiving.every((o) => o.aliases.length > 0);
  return byNumber || byAlias ? false : null;
}

const dayMonth = (key: string) => key.split("-").reverse().slice(0, 2).join("/");

/**
 * Coincide si el monto es el total, el saldo o la seña de la reserva, el
 * destinatario es una cuenta propia y la fecha es reciente. Lo que no se pudo
 * comparar (sin reserva, sin datos de las cuentas) no cuenta como error.
 */
export function compareReceipt(
  receipt: ReceiptData,
  ctx: { expectation: ReceiptExpectation | null; accounts: OwnAccount[]; sentAt: Date },
): ReceiptCheck {
  const matches: string[] = [];
  const problems: string[] = [];
  const clientProblems: string[] = [];
  let mismatch = false;
  let unknown = false;

  // Monto.
  const exp = ctx.expectation;
  const candidates: { label: string; amount: number }[] = [];
  if (exp?.total) {
    candidates.push({ label: "total", amount: exp.total });
    if (exp.depositPercent) {
      candidates.push({ label: `seña del ${exp.depositPercent}%`, amount: Math.round((exp.total * exp.depositPercent) / 100) });
    }
  }
  if (exp?.balance && exp.balance > 0 && exp.balance !== exp.total) candidates.push({ label: "saldo", amount: exp.balance });
  const expectedText = candidates.length > 0 ? candidates.map((c) => `${c.label} ${formatArs(c.amount)}`).join(", ") : null;

  if (receipt.amount == null) {
    unknown = true;
    problems.push("no se leyó el monto");
  } else if (receipt.currency === "USD") {
    unknown = true;
    problems.push("el comprobante está en dólares: comparar a mano");
  } else if (candidates.length === 0) {
    unknown = true;
    problems.push("no hay una reserva vinculada con total para comparar el monto");
  } else {
    const hit = candidates.find((c) => amountMatches(receipt.amount!, c.amount));
    if (hit) {
      matches.push(`monto = ${hit.label}`);
    } else {
      mismatch = true;
      problems.push(`el monto ${receiptAmount(receipt)} no es ${expectedText}`);
      clientProblems.push(`el monto no coincide con lo que tenemos de tu reserva`);
    }
  }

  // Destinatario.
  const own = payeeIsOwn(receipt, ctx.accounts);
  if (own === true) {
    matches.push("destinatario: cuenta propia");
  } else if (own === false) {
    mismatch = true;
    problems.push(`el destinatario (${[receipt.payeeName, receipt.payeeAccount].filter(Boolean).join(" ")}) no es una cuenta propia`);
    clientProblems.push("el destinatario no me figura como una de nuestras cuentas");
  } else {
    unknown = true;
    problems.push(
      receipt.payeeName || receipt.payeeAccount
        ? `no pude verificar el destinatario (${[receipt.payeeName, receipt.payeeAccount].filter(Boolean).join(" ")}): faltan datos de las cuentas propias en Configuración → Medios de pago (CBU/CVU y alias)`
        : "no se ve el destinatario",
    );
  }

  // Fecha.
  if (receipt.date) {
    const sentKey = formatDateInput(ctx.sentAt);
    const age = (keyToDate(sentKey).getTime() - keyToDate(receipt.date).getTime()) / DAY_MS;
    if (age < -1) {
      mismatch = true;
      problems.push(`la fecha (${dayMonth(receipt.date)}) es posterior al envío`);
      clientProblems.push(`la fecha del comprobante (${dayMonth(receipt.date)}) no me cierra`);
    } else if (age > RECEIPT_MAX_AGE_DAYS) {
      mismatch = true;
      problems.push(`la fecha (${dayMonth(receipt.date)}) es de hace más de ${RECEIPT_MAX_AGE_DAYS} días`);
      clientProblems.push(`la fecha del comprobante es del ${dayMonth(receipt.date)}`);
    } else {
      matches.push("fecha reciente");
    }
  } else {
    problems.push("no se leyó la fecha");
  }

  return {
    verdict: mismatch ? "mismatch" : unknown ? "unknown" : "match",
    matches,
    problems,
    clientProblems,
    expected: expectedText,
  };
}

/** Fuera del horario de atención para comprobantes: de 20 a 9 h (hora de Mendoza). */
export function isAfterHours(now: Date): boolean {
  const hour = mendozaHour(now);
  return hour >= 20 || hour < 9;
}

/**
 * Respuesta sugerida al cliente. Nunca dice que el pago o la reserva están
 * confirmados: eso lo hace el equipo después de verificarlo.
 */
export function receiptReplyText(receipt: ReceiptData, check: ReceiptCheck | null | undefined, now: Date): string {
  const amount = receiptAmount(receipt);
  const moment = receiptMoment(receipt);
  const what = `tu comprobante${amount ? ` de ${amount}` : ""}${moment ? ` del ${moment.split(" ")[0]}` : ""}`;
  const afterHours = isAfterHours(now) ? " Como es fuera de horario, lo ven a partir de las 9 h." : "";
  if (check?.verdict === "mismatch" && check.clientProblems.length > 0) {
    return `Recibí ${what}, ¡gracias! Veo que ${check.clientProblems.join(" y ")}, así que se lo paso al equipo para que lo revise y te confirme.${afterHours}`;
  }
  return `Recibí ${what}, lo veo bien 👌 El equipo lo va a verificar y te confirma la reserva.${afterHours}`;
}

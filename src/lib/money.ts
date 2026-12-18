import type { Currency } from "./domain";

/** Convierte "1,250.50" o "1250.5" a centimos. Lanza error si no es un monto valido. */
export function parseAmountToCents(input: string | number): number {
  const cents = tryParseAmountToCents(input);
  if (cents === null) throw new Error(`Monto invalido: "${input}"`);
  return cents;
}

export function tryParseAmountToCents(input: string | number): number | null {
  const raw = typeof input === "number" ? String(input) : input.trim().replace(/,/g, "");
  return /^\d+(\.\d{1,2})?$/.test(raw) ? Math.round(Number(raw) * 100) : null;
}

export function centsToAmount(cents: number): number {
  return cents / 100;
}

const LOCALE = "es-PE";

/** Como formatMoney, pero sin decimales cuando el monto es entero: "S/ 1,250". */
export function formatMoneyCorto(cents: number, currency: Currency): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(centsToAmount(cents));
}

export function formatMoney(cents: number, currency: Currency): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
  }).format(centsToAmount(cents));
}

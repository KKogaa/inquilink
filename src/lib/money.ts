import type { Currency } from "./domain";

/** Convierte "1,250.50" o "1250.5" a centimos. Lanza error si no es un monto valido. */
export function parseAmountToCents(input: string | number): number {
  const raw = typeof input === "number" ? String(input) : input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    throw new Error(`Monto invalido: "${input}"`);
  }
  return Math.round(Number(raw) * 100);
}

export function centsToAmount(cents: number): number {
  return cents / 100;
}

const LOCALE = "es-PE";

export function formatMoney(cents: number, currency: Currency): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
  }).format(centsToAmount(cents));
}

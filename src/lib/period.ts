/** Un periodo mensual de cobranza, ej. 2026-09. */
export type Period = { year: number; month: number };

const MONTHS_ES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre",
];

export function currentPeriod(today: Date = new Date()): Period {
  return { year: today.getFullYear(), month: today.getMonth() + 1 };
}

export function monthName({ month }: Period): string {
  return MONTHS_ES[month - 1];
}

export function formatPeriod({ year, month }: Period): string {
  return `${MONTHS_ES[month - 1]} ${year}`;
}

export function periodKey({ year, month }: Period): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function parsePeriodKey(key: string): Period | null {
  const match = /^(\d{4})-(\d{2})$/.exec(key);
  if (!match) return null;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year: Number(match[1]), month };
}

/** Fecha de vencimiento del periodo, ajustando dias que no existen (ej. 31 en febrero). */
export function dueDateFor({ year, month }: Period, dueDay: number): Date {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1, Math.min(dueDay, lastDay)));
}

export function addMonths(period: Period, delta: number): Period {
  const zeroBased = period.year * 12 + (period.month - 1) + delta;
  return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 };
}

export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

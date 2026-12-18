import type { Currency } from "../domain";
import { formatMoney } from "../money";

export type Dinero = { cents: number; moneda: Currency; texto: string };

/** Un monto: centimos enteros, su moneda y el texto ya formateado. Nunca se suma entre monedas. */
export function dinero(cents: number, moneda: string): Dinero {
  const m = moneda as Currency;
  return { cents, moneda: m, texto: formatMoney(cents, m) };
}

export function dia(fecha: Date | null): string | null {
  return fecha ? fecha.toISOString().slice(0, 10) : null;
}

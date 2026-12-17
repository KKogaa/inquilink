import { CURRENCIES, type Currency } from "./domain";
import { ESTADO_MES_1683_LABELS, type EstadoMes1683 } from "./sunat-pago";

export type EstadoFilaAnual = EstadoMes1683 | "sin deuda";

export const ESTADO_FILA_ANUAL_LABELS: Record<EstadoFilaAnual, string> = {
  ...ESTADO_MES_1683_LABELS,
  "sin deuda": "Nada que pagar",
};

export type MesSunat = {
  month: number;
  rentas: { currency: Currency; baseCents: number; estimadoCents: number }[];
  sunat: { sinPago: EstadoMes1683; pagos: { currency: string; amountCents: number }[] } | null;
};

export type MontosAnuales = {
  baseCents: number;
  estimadoCents: number;
  sunat: { pagadoCents: number; diferenciaCents: number } | null;
};

export type FilaAnual = MontosAnuales & { month: number; estado: EstadoFilaAnual | null };

export type ResumenMoneda = { currency: Currency; filas: FilaAnual[]; total: MontosAnuales };

function sumar<T>(items: T[], monto: (item: T) => number): number {
  return items.reduce((sum, item) => sum + monto(item), 0);
}

function estadoDeMoneda(
  sinPago: EstadoMes1683,
  pagadoCents: number,
  estimadoCents: number,
): EstadoFilaAnual {
  if (pagadoCents > 0) return "pagado";
  return estimadoCents > 0 ? sinPago : "sin deuda";
}

function fila({ month, rentas, sunat }: MesSunat, currency: Currency): FilaAnual {
  const renta = rentas.find((item) => item.currency === currency);
  const baseCents = renta?.baseCents ?? 0;
  const estimadoCents = renta?.estimadoCents ?? 0;
  if (!sunat) return { month, baseCents, estimadoCents, sunat: null, estado: null };
  const pagos = sunat.pagos.filter((pago) => pago.currency === currency);
  const pagadoCents = sumar(pagos, (pago) => pago.amountCents);
  return {
    month,
    baseCents,
    estimadoCents,
    sunat: { pagadoCents, diferenciaCents: pagadoCents - estimadoCents },
    estado: estadoDeMoneda(sunat.sinPago, pagadoCents, estimadoCents),
  };
}

function totalizar(filas: FilaAnual[]): MontosAnuales {
  const conSunat = filas.flatMap(({ sunat }) => sunat ?? []);
  return {
    baseCents: sumar(filas, (item) => item.baseCents),
    estimadoCents: sumar(filas, (item) => item.estimadoCents),
    sunat: conSunat.length
      ? {
          pagadoCents: sumar(conSunat, (item) => item.pagadoCents),
          diferenciaCents: sumar(conSunat, (item) => item.diferenciaCents),
        }
      : null,
  };
}

function tieneDatos({ rentas, sunat }: MesSunat, currency: Currency): boolean {
  return [...rentas, ...(sunat?.pagos ?? [])].some((item) => item.currency === currency);
}

function apareceEnElAnio(meses: MesSunat[], currency: Currency): boolean {
  return currency === "PEN" || meses.some((mes) => tieneDatos(mes, currency));
}

function resumenDeMoneda(meses: MesSunat[], currency: Currency): ResumenMoneda {
  const filas = meses.map((mes) => fila(mes, currency));
  return { currency, filas, total: totalizar(filas) };
}

export function armarResumenSunat(meses: MesSunat[]): ResumenMoneda[] {
  return CURRENCIES.filter((currency) => apareceEnElAnio(meses, currency)).map((currency) =>
    resumenDeMoneda(meses, currency),
  );
}

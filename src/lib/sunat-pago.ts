import { z } from "zod";
import { db } from "./db";
import { CURRENCIES, currencySchema, type Currency } from "./domain";
import { tryParseAmountToCents } from "./money";
import { addMonths, parsePeriodKey, type Period } from "./period";
import { fechaVencimiento1683 } from "./sunat-vencimiento";

export type EstadoMes1683 = "pagado" | "pendiente" | "vencido" | "sin fecha";

export const ESTADO_MES_1683_LABELS: Record<EstadoMes1683, string> = {
  pagado: "Pagado",
  pendiente: "Pendiente",
  vencido: "Vencido",
  "sin fecha": "Sin fecha",
};

const periodoSchema = z.string().transform((value, ctx): Period => {
  const period = parsePeriodKey(value);
  if (period) return period;
  ctx.addIssue({ code: "custom", message: "Periodo invalido" });
  return z.NEVER;
});

const montoSchema = z.string().transform((value, ctx): number => {
  const cents = tryParseAmountToCents(value);
  if (cents !== null && cents > 0) return cents;
  ctx.addIssue({ code: "custom", message: "El monto debe ser un numero mayor que cero" });
  return z.NEVER;
});

export const pagoSunatSchema = z.object({
  periodo: periodoSchema,
  currency: currencySchema,
  amountCents: montoSchema,
  paidAt: z.iso.date("Fecha de pago invalida").transform((value) => new Date(value)),
  numeroOrden: z.string().trim().min(1, "Ingresa el numero de orden de tu constancia"),
});

export type PagoSunatInput = z.infer<typeof pagoSunatSchema>;

function columnas({ periodo, ...datos }: PagoSunatInput) {
  return { ...datos, periodYear: periodo.year, periodMonth: periodo.month };
}

export async function registrarPago1683(input: PagoSunatInput): Promise<void> {
  await db.sunatPago.create({ data: columnas(input) });
}

export async function actualizarPago1683(id: string, input: PagoSunatInput): Promise<boolean> {
  const { count } = await db.sunatPago.updateMany({ where: { id }, data: columnas(input) });
  return count > 0;
}

export async function eliminarPago1683(id: string): Promise<void> {
  await db.sunatPago.deleteMany({ where: { id } });
}

function sumarCents(pagos: { amountCents: number }[]): number {
  return pagos.reduce((sum, pago) => sum + pago.amountCents, 0);
}

export function compararConEstimado(
  pagos: { currency: string; amountCents: number }[],
  estimados: { currency: Currency; estimadoCents: number }[],
) {
  const pagado = Map.groupBy(pagos, (pago) => pago.currency);
  const estimado = new Map(estimados.map((item) => [item.currency, item.estimadoCents]));
  return CURRENCIES.filter((currency) => pagado.has(currency)).map((currency) => {
    const pagadoCents = sumarCents(pagado.get(currency)!);
    const estimadoCents = estimado.get(currency) ?? 0;
    return { currency, pagadoCents, estimadoCents, diferenciaCents: pagadoCents - estimadoCents };
  });
}

export function getPagos1683(year: number, month: number) {
  return db.sunatPago.findMany({
    where: { periodYear: year, periodMonth: month },
    orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
  });
}

export function hoyEnLima(ahora: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(ahora);
}

/** El mes cuyo 1683 vence ahora: el anterior al mes actual en Lima. */
export function periodoAPagar(ahora: Date): Period {
  const [year, month] = hoyEnLima(ahora).split("-").map(Number);
  return addMonths({ year, month }, -1);
}

/** Dias de hoy (Lima) hasta el vencimiento; negativo si ya vencio. */
export function diasParaVencer(dueDate: Date, ahora: Date): number {
  const dia = (iso: string) => Date.parse(iso.slice(0, 10)) / 86_400_000;
  return dia(dueDate.toISOString()) - dia(hoyEnLima(ahora));
}

export type EstadoTarjeta =
  | { tipo: "pendiente" }
  | { tipo: "parcial"; pagadoCents: number }
  | { tipo: "pagado"; fecha: Date };

/** Estado de una moneda en la tarjeta mensual: pagado solo si lo pagado cubre el estimado. */
export function estadoTarjeta(
  estimadoCents: number,
  pagos: { amountCents: number; paidAt: Date }[],
): EstadoTarjeta {
  if (pagos.length === 0) return { tipo: "pendiente" };
  const pagadoCents = sumarCents(pagos);
  if (pagadoCents < estimadoCents) return { tipo: "parcial", pagadoCents };
  return { tipo: "pagado", fecha: pagos[pagos.length - 1].paidAt };
}

export function estadoSinPago(dueDate: Date | null, ahora: Date): EstadoMes1683 {
  if (!dueDate) return "sin fecha";
  const hoy = hoyEnLima(ahora);
  return hoy > dueDate.toISOString().slice(0, 10) ? "vencido" : "pendiente";
}

export async function estadoMes1683(
  year: number,
  month: number,
  ahora: Date = new Date(),
): Promise<EstadoMes1683> {
  const pagos = await db.sunatPago.count({ where: { periodYear: year, periodMonth: month } });
  if (pagos > 0) return "pagado";
  return estadoSinPago(await fechaVencimiento1683(year, month), ahora);
}

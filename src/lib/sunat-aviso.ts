import { db } from "./db";
import { wherePago, type ContextoGrupo } from "./grupo";
import type { Currency } from "./domain";
import { addMonths, parsePeriodKey, type Period } from "./period";
import { getPagos1683, hoyEnLima } from "./sunat-pago";
import { getRuc, fechaVencimiento1683 } from "./sunat-vencimiento";
import { rentaRecibidaPorMes } from "./tax";

const DIAS_DE_AVISO = 5;
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const PERIODOS_ATRAS = 12;

export type MontoPendiente = { currency: Currency; cents: number };

export type AvisoMes =
  | { tipo: "por vencer" | "vencido"; period: Period; dueDate: Date; montos: MontoPendiente[] }
  | { tipo: "sin fecha"; period: Period; montos: MontoPendiente[] };

export type Avisos1683 = { avisos: AvisoMes[]; falta: "ruc" | null };

const indice = ({ year, month }: Period) => year * 12 + month;

/** Primer mes (Lima) con un cobro registrado en el grupo; antes de el no se avisa nada. */
export async function primerPeriodoConCobros(ctx: ContextoGrupo): Promise<Period | null> {
  const primero = await db.payment.findFirst({
    where: wherePago(ctx),
    orderBy: { paidAt: "asc" },
    select: { paidAt: true },
  });
  return primero ? parsePeriodKey(primero.paidAt.toISOString().slice(0, 7)) : null;
}

async function montosPendientes(ctx: ContextoGrupo, period: Period): Promise<MontoPendiente[]> {
  const [rentas, pagos] = await Promise.all([
    rentaRecibidaPorMes(ctx, period.year, period.month),
    getPagos1683(ctx, period.year, period.month),
  ]);
  return rentas
    .map(({ currency, estimadoCents }) => {
      const pagado = pagos
        .filter((pago) => pago.currency === currency)
        .reduce((suma, pago) => suma + pago.amountCents, 0);
      return { currency, cents: estimadoCents - pagado };
    })
    .filter(({ cents }) => cents > 0);
}

function clasificar(
  period: Period,
  montos: MontoPendiente[],
  dueDate: Date | null,
  hoy: string,
): AvisoMes | null {
  if (!dueDate) return { tipo: "sin fecha", period, montos };
  if (hoy > dueDate.toISOString().slice(0, 10)) return { tipo: "vencido", period, dueDate, montos };
  const diasRestantes = (dueDate.getTime() - Date.parse(hoy)) / MS_POR_DIA;
  return diasRestantes <= DIAS_DE_AVISO ? { tipo: "por vencer", period, dueDate, montos } : null;
}

/** Todo 1683 impago que vence pronto o ya vencio, del mas antiguo al mas reciente. */
export async function getAvisos1683(
  ctx: ContextoGrupo,
  ahora: Date = new Date(),
): Promise<Avisos1683> {
  const hoy = hoyEnLima(ahora);
  const ultimo = addMonths(parsePeriodKey(hoy.slice(0, 7))!, -1);
  const [primero, ruc] = await Promise.all([primerPeriodoConCobros(ctx), getRuc(ctx)]);
  if (!primero) return { avisos: [], falta: null };

  const periodos = Array.from({ length: PERIODOS_ATRAS }, (_, i) => addMonths(ultimo, -i))
    .filter((period) => indice(period) >= indice(primero))
    .reverse();

  const avisos = await Promise.all(
    periodos.map(async (period) => {
      const montos = await montosPendientes(ctx, period);
      if (montos.length === 0) return null;
      return clasificar(period, montos, await fechaVencimiento1683(ctx, period.year, period.month), hoy);
    }),
  );
  const pendientes = avisos.filter((aviso): aviso is AvisoMes => aviso !== null);
  const sinFecha = pendientes.some(({ tipo }) => tipo === "sin fecha");
  return { avisos: pendientes, falta: sinFecha && !ruc ? "ruc" : null };
}

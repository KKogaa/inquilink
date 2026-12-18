import type { ContextoGrupo } from "./grupo";
import { addMonths, parsePeriodKey, type Period } from "./period";
import { estadoMes1683, hoyEnLima, type EstadoMes1683 } from "./sunat-pago";
import { fechaVencimiento1683 } from "./sunat-vencimiento";

const DIAS_DE_AVISO = 5;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

export type Aviso1683 =
  | { tipo: "por vencer" | "vencido"; period: Period; dueDate: Date }
  | { tipo: "sin fecha"; period: Period };

function avisoDe(
  period: Period,
  estado: EstadoMes1683,
  dueDate: Date | null,
  hoy: string,
): Aviso1683 | null {
  if (estado === "pagado") return null;
  if (!dueDate) return { tipo: "sin fecha", period };
  if (estado === "vencido") return { tipo: "vencido", period, dueDate };
  const diasRestantes = (dueDate.getTime() - Date.parse(hoy)) / MS_POR_DIA;
  return diasRestantes <= DIAS_DE_AVISO ? { tipo: "por vencer", period, dueDate } : null;
}

export async function getAviso1683(
  ctx: ContextoGrupo,
  ahora: Date = new Date(),
): Promise<Aviso1683 | null> {
  const hoy = hoyEnLima(ahora);
  const period = addMonths(parsePeriodKey(hoy.slice(0, 7))!, -1);
  const [estado, dueDate] = await Promise.all([
    estadoMes1683(ctx, period.year, period.month, ahora),
    fechaVencimiento1683(ctx, period.year, period.month),
  ]);
  return avisoDe(period, estado, dueDate, hoy);
}

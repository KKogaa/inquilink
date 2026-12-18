import { z } from "zod";
import { db } from "@/lib/db";
import { whereContrato, wherePago, type ContextoGrupo, type PropertyScope } from "@/lib/grupo";
import { currencySchema, paymentMethodSchema, type Resultado } from "@/lib/domain";
import { parseAmountToCents } from "@/lib/money";
import { parsePeriodKey } from "@/lib/period";

const periodSchema = z.string().transform((value, ctx) => {
  const period = parsePeriodKey(value);
  if (!period) {
    ctx.addIssue({ code: "custom", message: "Periodo invalido" });
    return z.NEVER;
  }
  return period;
});

export const pagoSchema = z.object({
  leaseId: z.string().min(1),
  paidAt: z.iso.date(),
  amount: z.string().min(1),
  currency: currencySchema,
  method: paymentMethodSchema,
  reference: z.string().trim().optional(),
  period: periodSchema,
});

export type PagoInput = z.output<typeof pagoSchema>;

export type PagoPreparado = {
  leaseId: string;
  chargeId: string | null;
  periodYear: number;
  periodMonth: number;
  paidAt: string;
  amountCents: number;
  currency: PagoInput["currency"];
  method: PagoInput["method"];
  reference: string | null;
};

/** Valida el monto y la moneda y busca el cargo de alquiler del periodo; no escribe. */
export async function prepararPago(
  ctx: ContextoGrupo,
  input: PagoInput,
): Promise<Resultado<PagoPreparado>> {
  const { leaseId, paidAt, amount, currency, method, reference, period } = input;

  let amountCents: number;
  try {
    amountCents = parseAmountToCents(amount);
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }

  const lease = await db.lease.findFirst({
    where: { id: leaseId, ...whereContrato(ctx) },
    select: { currency: true },
  });
  if (!lease) return { ok: false, error: "El contrato no existe" };

  // El pago se imputa al cargo de alquiler del periodo, si ya existe.
  const charge = await db.charge.findUnique({
    where: {
      leaseId_type_periodYear_periodMonth: {
        leaseId,
        type: "RENT",
        periodYear: period.year,
        periodMonth: period.month,
      },
    },
  });

  const expected = charge ?? lease;
  if (expected.currency !== currency) {
    const origen = charge ? "El cargo de ese mes" : "El contrato";
    return { ok: false, error: `${origen} esta en ${expected.currency}: registra el pago en esa moneda` };
  }

  return {
    ok: true,
    valor: {
      leaseId,
      chargeId: charge?.id ?? null,
      periodYear: period.year,
      periodMonth: period.month,
      paidAt,
      amountCents,
      currency,
      method,
      reference: reference || null,
    },
  };
}

export async function guardarPago(ctx: ContextoGrupo, pago: PagoPreparado): Promise<boolean> {
  const lease = await db.lease.findFirst({
    where: { id: pago.leaseId, ...whereContrato(ctx) },
    select: { id: true },
  });
  if (!lease) return false;
  if (pago.chargeId) {
    const charge = await db.charge.findFirst({
      where: { id: pago.chargeId, leaseId: lease.id },
      select: { id: true },
    });
    if (!charge) return false;
  }

  await db.payment.create({
    data: {
      leaseId: pago.leaseId,
      chargeId: pago.chargeId,
      periodYear: pago.periodYear,
      periodMonth: pago.periodMonth,
      paidAt: new Date(pago.paidAt),
      amountCents: pago.amountCents,
      currency: pago.currency,
      method: pago.method,
      reference: pago.reference,
    },
  });
  return true;
}

export type TotalPagosMoneda = { currency: string; pagadoCents: number; pagos: number };

/**
 * Una pagina de pagos (mas recientes primero) entre `desde` y `hasta` (ambos dias inclusive) y los
 * totales del filtro completo por moneda, para la herramienta MCP.
 */
export async function listarPagos(
  ctx: ContextoGrupo,
  {
    scope = {},
    desde,
    hasta,
    contratoId,
    limite,
    desplazamiento,
  }: {
    scope?: PropertyScope;
    desde?: Date;
    hasta?: Date;
    contratoId?: string;
    limite: number;
    desplazamiento: number;
  },
) {
  const finExclusivo = hasta ? new Date(hasta.getTime() + 86_400_000) : undefined;
  const pagos = await db.payment.findMany({
    where: {
      ...wherePago(ctx, scope),
      ...(contratoId ? { leaseId: contratoId } : {}),
      ...(desde || finExclusivo ? { paidAt: { ...(desde ? { gte: desde } : {}), ...(finExclusivo ? { lt: finExclusivo } : {}) } } : {}),
    },
    orderBy: [{ paidAt: "desc" }, { id: "asc" }],
    include: {
      charge: { select: { type: true, periodYear: true, periodMonth: true } },
      lease: {
        select: {
          id: true,
          tenant: { select: { fullName: true } },
          unit: { select: { label: true, property: { select: { id: true, name: true } } } },
        },
      },
    },
  });

  const totales: TotalPagosMoneda[] = [...Map.groupBy(pagos, (pago) => pago.currency)].map(([currency, grupo]) => ({
    currency,
    pagadoCents: grupo.reduce((suma, pago) => suma + pago.amountCents, 0),
    pagos: grupo.length,
  }));

  return { filas: pagos.slice(desplazamiento, desplazamiento + limite), total: pagos.length, totales };
}

import { z } from "zod";
import { db } from "@/lib/db";
import { whereContrato, type ContextoGrupo } from "@/lib/grupo";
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

/** Falso (sin escribir) si el contrato o el cargo no son del grupo. */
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

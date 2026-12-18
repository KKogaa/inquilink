import { z } from "zod";
import { db } from "@/lib/db";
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
export async function prepararPago(input: PagoInput): Promise<Resultado<PagoPreparado>> {
  const { leaseId, paidAt, amount, currency, method, reference, period } = input;

  let amountCents: number;
  try {
    amountCents = parseAmountToCents(amount);
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }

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

  const expected =
    charge ??
    (await db.lease.findUniqueOrThrow({ where: { id: leaseId }, select: { currency: true } }));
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

export async function guardarPago(pago: PagoPreparado): Promise<void> {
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
}

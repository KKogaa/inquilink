"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner, UnauthorizedError } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  currencySchema,
  depositHeldCents,
  depositMovementTypeSchema,
  paymentMethodSchema,
} from "@/lib/domain";
import { parseAmountToCents } from "@/lib/money";
import { generateRentCharges } from "@/lib/queries";
import { parsePeriodKey } from "@/lib/period";

const periodSchema = z.string().transform((value, ctx) => {
  const period = parsePeriodKey(value);
  if (!period) {
    ctx.addIssue({ code: "custom", message: "Periodo invalido" });
    return z.NEVER;
  }
  return period;
});

const paymentSchema = z.object({
  leaseId: z.string().min(1),
  paidAt: z.iso.date(),
  amount: z.string().min(1),
  currency: currencySchema,
  method: paymentMethodSchema,
  reference: z.string().trim().optional(),
  period: periodSchema,
});

export type ActionResult = { ok: true } | { ok: false; error: string };

export async function registerPayment(formData: FormData): Promise<ActionResult> {
  try {
    await requireOwner();
  } catch (error) {
    // La falta de sesion la resuelve auth.protect(); esto es solo la lista blanca.
    if (error instanceof UnauthorizedError) return { ok: false, error: error.message };
    throw error;
  }

  const parsed = paymentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos invalidos" };
  }
  const { leaseId, paidAt, amount, currency, method, reference, period } = parsed.data;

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

  await db.payment.create({
    data: {
      leaseId,
      chargeId: charge?.id ?? null,
      periodYear: period.year,
      periodMonth: period.month,
      paidAt: new Date(paidAt),
      amountCents,
      currency,
      method,
      reference: reference || null,
    },
  });

  revalidatePath("/");
  return { ok: true };
}

/** Invocada directamente desde un <form>, por eso no devuelve valor. */
export async function generateChargesForPeriod(formData: FormData): Promise<void> {
  await requireOwner();

  const period = parsePeriodKey(String(formData.get("period") ?? ""));
  if (!period) return;

  // Sin propertyId genera los cargos de todos los edificios.
  const propertyId = String(formData.get("propertyId") ?? "") || undefined;

  await generateRentCharges(period, { propertyId });
  revalidatePath("/");
}

const depositMovementSchema = z.object({
  leaseId: z.string().min(1),
  type: depositMovementTypeSchema,
  occurredAt: z.iso.date(),
  amount: z.string().min(1),
  method: paymentMethodSchema,
  reference: z.string().trim().optional(),
  reason: z.string().trim().optional(),
});

/**
 * Registra un movimiento de la garantia: recibida a la firma, devuelta al salir,
 * o retenida. No toca la cobranza del mes: la garantia nunca fue ingreso.
 */
export async function registerDepositMovement(formData: FormData): Promise<ActionResult> {
  try {
    await requireOwner();
  } catch (error) {
    if (error instanceof UnauthorizedError) return { ok: false, error: error.message };
    throw error;
  }

  const parsed = depositMovementSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos invalidos" };
  }
  const { leaseId, type, occurredAt, amount, method, reference, reason } = parsed.data;

  let amountCents: number;
  try {
    amountCents = parseAmountToCents(amount);
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
  if (amountCents <= 0) return { ok: false, error: "El monto debe ser mayor a cero" };

  const lease = await db.lease.findUnique({
    where: { id: leaseId },
    include: { depositMovements: true },
  });
  if (!lease) return { ok: false, error: "El contrato no existe" };

  // No se puede devolver ni retener mas garantia de la que hay en custodia.
  if (type !== "RECEIVED") {
    const held = depositHeldCents(lease.depositMovements);
    if (amountCents > held) {
      return { ok: false, error: `Solo hay ${(held / 100).toFixed(2)} ${lease.currency} en custodia` };
    }
  }

  await db.depositMovement.create({
    data: {
      leaseId,
      type,
      occurredAt: new Date(occurredAt),
      amountCents,
      currency: lease.currency,
      method,
      reference: reference || null,
      reason: reason || null,
    },
  });

  revalidatePath("/");
  return { ok: true };
}

const moveOutSchema = z.object({
  leaseId: z.string().min(1),
  movedOutAt: z.iso.date(),
  noticeGivenAt: z.union([z.iso.date(), z.literal("")]).optional(),
});

/**
 * Cierra el contrato con la fecha de entrega de la unidad y la del preaviso.
 * Con esas dos fechas se decide si la garantia se devuelve o se retiene.
 */
export async function registerMoveOut(formData: FormData): Promise<ActionResult> {
  try {
    await requireOwner();
  } catch (error) {
    if (error instanceof UnauthorizedError) return { ok: false, error: error.message };
    throw error;
  }

  const parsed = moveOutSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos invalidos" };
  }
  const { leaseId, movedOutAt, noticeGivenAt } = parsed.data;

  const lease = await db.lease.findUnique({ where: { id: leaseId } });
  if (!lease) return { ok: false, error: "El contrato no existe" };

  await db.lease.update({
    where: { id: leaseId },
    data: {
      movedOutAt: new Date(movedOutAt),
      noticeGivenAt: noticeGivenAt ? new Date(noticeGivenAt) : lease.noticeGivenAt,
      status: "ENDED",
      endDate: lease.endDate ?? new Date(movedOutAt),
    },
  });

  revalidatePath("/");
  return { ok: true };
}

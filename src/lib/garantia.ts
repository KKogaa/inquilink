import { z } from "zod";
import { db } from "@/lib/db";
import { whereContrato, type ContextoGrupo } from "@/lib/grupo";
import {
  depositHeldCents,
  depositMovementTypeSchema,
  paymentMethodSchema,
  type Resultado,
} from "@/lib/domain";
import { parseAmountToCents } from "@/lib/money";

export const movimientoGarantiaSchema = z.object({
  leaseId: z.string().min(1),
  type: depositMovementTypeSchema,
  occurredAt: z.iso.date(),
  amount: z.string().min(1),
  method: paymentMethodSchema,
  reference: z.string().trim().optional(),
  reason: z.string().trim().optional(),
});

export type MovimientoGarantiaInput = z.output<typeof movimientoGarantiaSchema>;

export type MovimientoGarantiaPreparado = {
  leaseId: string;
  type: MovimientoGarantiaInput["type"];
  occurredAt: string;
  amountCents: number;
  currency: string;
  method: MovimientoGarantiaInput["method"];
  reference: string | null;
  reason: string | null;
};

/** Valida monto, contrato y custodia disponible; no escribe. */
export async function prepararMovimientoGarantia(
  ctx: ContextoGrupo,
  input: MovimientoGarantiaInput,
): Promise<Resultado<MovimientoGarantiaPreparado>> {
  const { leaseId, type, occurredAt, amount, method, reference, reason } = input;

  let amountCents: number;
  try {
    amountCents = parseAmountToCents(amount);
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
  if (amountCents <= 0) return { ok: false, error: "El monto debe ser mayor a cero" };

  const lease = await db.lease.findFirst({
    where: { id: leaseId, ...whereContrato(ctx) },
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

  return {
    ok: true,
    valor: {
      leaseId,
      type,
      occurredAt,
      amountCents,
      currency: lease.currency,
      method,
      reference: reference || null,
      reason: reason || null,
    },
  };
}

/** Falso (sin escribir) si el contrato no es del grupo. */
export async function guardarMovimientoGarantia(
  ctx: ContextoGrupo,
  movimiento: MovimientoGarantiaPreparado,
): Promise<boolean> {
  const lease = await db.lease.findFirst({
    where: { id: movimiento.leaseId, ...whereContrato(ctx) },
    select: { id: true },
  });
  if (!lease) return false;

  await db.depositMovement.create({
    data: {
      leaseId: movimiento.leaseId,
      type: movimiento.type,
      occurredAt: new Date(movimiento.occurredAt),
      amountCents: movimiento.amountCents,
      currency: movimiento.currency,
      method: movimiento.method,
      reference: movimiento.reference,
      reason: movimiento.reason,
    },
  });
  return true;
}

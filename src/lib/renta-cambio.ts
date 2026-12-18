import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { whereContrato, type ContextoGrupo } from "./grupo";
import { rentaVigente, type Currency, type RentTerms } from "./domain";
import { parseAmountToCents } from "./money";
import { formatPeriod, parsePeriodKey, type Period } from "./period";

export const rentChangeSchema = z.object({
  leaseId: z.string().min(1, "Falta el contrato"),
  period: z.string().transform((value, ctx) => {
    const period = parsePeriodKey(value);
    if (period) return period;
    ctx.addIssue({ code: "custom", message: "Elige el mes desde el que rige" });
    return z.NEVER;
  }),
  rent: z.string().transform((value, ctx) => {
    const cents = /^\s*-/.test(value) ? 0 : toCents(value);
    if (cents === null) ctx.addIssue({ code: "custom", message: "Monto invalido" });
    else if (cents <= 0) ctx.addIssue({ code: "custom", message: "El alquiler debe ser mayor a cero" });
    return cents ?? z.NEVER;
  }),
  /** Que hacer con los cargos ya generados. Sin respuesta, primero se pregunta. */
  charges: z.enum(["update", "keep"]).optional(),
});

function toCents(value: string): number | null {
  try {
    return parseAmountToCents(value);
  } catch {
    return null;
  }
}

export type RentChangeInput = z.infer<typeof rentChangeSchema>;

export type AffectedCharge = {
  period: string;
  amountCents: number;
  currency: Currency;
  hasPayments: boolean;
};

export type RentChangeResult =
  | { status: "saved" }
  | { status: "confirm"; charges: AffectedCharge[] }
  | { status: "error"; error: string };

/**
 * Registra el nuevo alquiler desde un mes. Si ya hay cargos que ese cambio alcanzaria,
 * no guarda nada hasta saber que hacer con ellos. Un cargo con pagos nunca se toca.
 */
export async function recordRentChange(
  ctx: ContextoGrupo,
  input: RentChangeInput,
): Promise<RentChangeResult> {
  return db.$transaction((tx) => applyRentChange(ctx, input, tx));
}

async function applyRentChange(
  ctx: ContextoGrupo,
  { leaseId, period, rent, charges: decision }: RentChangeInput,
  tx: Prisma.TransactionClient,
): Promise<RentChangeResult> {
  const lease = await tx.lease.findFirst({
    where: { id: leaseId, ...whereContrato(ctx) },
    include: {
      rentChanges: true,
      charges: {
        where: { type: "RENT" },
        include: { _count: { select: { payments: true } } },
        orderBy: [{ periodYear: "asc" }, { periodMonth: "asc" }],
      },
    },
  });
  if (!lease) return { status: "error", error: "El contrato no existe" };
  if (lease.status !== "ACTIVE") {
    return { status: "error", error: "Solo se puede cambiar el alquiler de un contrato activo" };
  }

  const start = { year: lease.startDate.getUTCFullYear(), month: lease.startDate.getUTCMonth() + 1 };
  if (isBefore(period, start)) {
    return {
      status: "error",
      error: `El cambio no puede regir antes del inicio del contrato (${formatPeriod(start)})`,
    };
  }

  // Un cambio posterior ya registrado sigue mandando desde su propio mes.
  const nextChange = lease.rentChanges
    .map((change) => ({ year: change.effectiveYear, month: change.effectiveMonth }))
    .filter((other) => isBefore(period, other))
    .sort((a, b) => (isBefore(a, b) ? -1 : 1))[0];
  const affected = lease.charges.filter((charge) => {
    const chargePeriod = { year: charge.periodYear, month: charge.periodMonth };
    return !isBefore(chargePeriod, period) && (!nextChange || isBefore(chargePeriod, nextChange));
  });

  if (affected.length > 0 && !decision) {
    return {
      status: "confirm",
      charges: affected.map((charge) => ({
        period: formatPeriod({ year: charge.periodYear, month: charge.periodMonth }),
        amountCents: charge.amountCents,
        currency: charge.currency as Currency,
        hasPayments: charge._count.payments > 0,
      })),
    };
  }

  const key = { leaseId, effectiveYear: period.year, effectiveMonth: period.month };
  await tx.rentChange.upsert({
    where: { leaseId_effectiveYear_effectiveMonth: key },
    update: { rentCents: rent },
    create: { ...key, rentCents: rent },
  });

  if (decision === "update") {
    await tx.charge.updateMany({
      where: { id: { in: affected.map((charge) => charge.id) }, payments: { none: {} } },
      data: { amountCents: rent },
    });
  }

  return { status: "saved" };
}

function isBefore(a: Period, b: Period): boolean {
  return a.year < b.year || (a.year === b.year && a.month < b.month);
}

/** El contrato con su alquiler inicial y los cambios en orden de vigencia. */
export async function getRentHistory(ctx: ContextoGrupo, leaseId: string) {
  return db.lease.findFirst({
    where: { id: leaseId, ...whereContrato(ctx) },
    select: {
      id: true,
      status: true,
      currency: true,
      rentCents: true,
      startDate: true,
      unit: { select: { label: true } },
      tenant: { select: { fullName: true } },
      rentChanges: { orderBy: [{ effectiveYear: "asc" }, { effectiveMonth: "asc" }] },
    },
  });
}

export type RentHistory = NonNullable<Awaited<ReturnType<typeof getRentHistory>>>;

export function currentRentCents(lease: RentTerms, today = new Date()): number {
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" })
    .format(today)
    .split("-")
    .map(Number);
  return rentaVigente(lease, { year, month });
}

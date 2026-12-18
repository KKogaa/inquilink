import { db } from "./db";
import { whereInquilino, type ContextoGrupo } from "./grupo";
import { chargePaidCents, depositHeldCents, type Currency } from "./domain";
import { hoyEnLima } from "./sunat-pago";

export async function getTenantHistory(ctx: ContextoGrupo, id: string) {
  const tenant = await db.tenant.findFirst({
    where: { id, ...whereInquilino(ctx) },
    include: {
      property: true,
      leases: {
        orderBy: { startDate: "desc" },
        include: {
          unit: true,
          rentChanges: true,
          charges: {
            orderBy: [{ periodYear: "asc" }, { periodMonth: "asc" }, { type: "asc" }],
            include: { payments: true },
          },
          payments: { orderBy: { paidAt: "asc" }, include: { charge: true } },
          depositMovements: { orderBy: { occurredAt: "asc" } },
        },
      },
    },
  });
  if (!tenant) return null;

  const otherRecords = tenant.docNumber
    ? await db.tenant.findMany({
        where: {
          id: { not: tenant.id },
          docType: tenant.docType,
          docNumber: tenant.docNumber,
          ...whereInquilino(ctx),
        },
        include: { property: true },
        orderBy: { property: { name: "asc" } },
      })
    : [];

  return { tenant, otherRecords };
}

type Amount = { currency: string; amountCents: number };

type LeaseAmounts = {
  charges: (Amount & { payments: Amount[] })[];
  payments: Amount[];
  depositMovements: (Amount & { type: string })[];
};

export type CurrencyTotals = {
  currency: Currency;
  paidCents: number;
  debtCents: number;
  heldCents: number;
};

export function totalsByCurrency(leases: LeaseAmounts[]): CurrencyTotals[] {
  const charges = leases.flatMap((lease) => lease.charges);
  const payments = leases.flatMap((lease) => lease.payments);
  const movements = leases.flatMap((lease) => lease.depositMovements);
  const currencies = new Set([...charges, ...payments, ...movements].map((row) => row.currency));

  return [...currencies].sort().map((currency) => ({
    currency: currency as Currency,
    paidCents: sumCents(payments.filter((payment) => payment.currency === currency)),
    debtCents: charges
      .filter((charge) => charge.currency === currency)
      .reduce((sum, charge) => sum + Math.max(0, charge.amountCents - chargePaidCents(charge)), 0),
    heldCents: depositHeldCents(movements.filter((movement) => movement.currency === currency)),
  }));
}

type BehaviorPayment = Amount & {
  paidAt: Date;
  chargeId: string | null;
  periodYear: number | null;
  periodMonth: number | null;
};

type BehaviorCharge = Amount & {
  type: string;
  dueDate: Date;
  periodYear: number;
  periodMonth: number;
  payments: (Amount & { paidAt: Date })[];
};

type BehaviorLease = {
  status: string;
  charges: BehaviorCharge[];
  payments: BehaviorPayment[];
  depositMovements: (Amount & { type: string; reason: string | null })[];
};

export type PaymentBehavior = {
  currency: Currency;
  dueCount: number;
  onTimeCount: number;
  onTimePercent: number | null;
  lateCount: number;
  averageDaysLate: number | null;
  overdueDebtCents: number;
  retainedCents: number;
  refundedCents: number;
  retainedReasons: string[];
  refundedReasons: string[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(toDay) - Date.parse(fromDay)) / DAY_MS);
}

export function paymentBehavior(leases: BehaviorLease[], now: Date = new Date()): PaymentBehavior[] {
  const today = hoyEnLima(now);
  const outcomes = leases.flatMap((lease) => chargeOutcomes(lease, today));
  const movements = leases
    .filter((lease) => lease.status === "ENDED")
    .flatMap((lease) => lease.depositMovements)
    .filter((movement) => movement.type === "RETAINED" || movement.type === "REFUNDED");
  const currencies = [...new Set([...outcomes, ...movements].map((row) => row.currency))].sort();

  return currencies.map((currency) => {
    const rent = outcomes.filter((o) => o.currency === currency && o.isRent);
    const late = rent.filter((o) => o.daysLate > 0);
    const kept = movements.filter((m) => m.currency === currency);
    const retained = kept.filter((m) => m.type === "RETAINED");
    const refunded = kept.filter((m) => m.type === "REFUNDED");
    return {
      currency: currency as Currency,
      dueCount: rent.length,
      onTimeCount: rent.length - late.length,
      onTimePercent: rent.length > 0 ? Math.round(((rent.length - late.length) / rent.length) * 100) : null,
      lateCount: late.length,
      averageDaysLate:
        late.length > 0 ? Math.round((sumDays(late) / late.length) * 10) / 10 : null,
      overdueDebtCents: outcomes
        .filter((o) => o.currency === currency)
        .reduce((sum, o) => sum + o.balanceCents, 0),
      retainedCents: sumCents(retained),
      refundedCents: sumCents(refunded),
      retainedReasons: reasonsOf(retained),
      refundedReasons: reasonsOf(refunded),
    };
  });
}

type ChargeOutcome = { currency: string; isRent: boolean; balanceCents: number; daysLate: number };

function chargeOutcomes(lease: BehaviorLease, today: string): ChargeOutcome[] {
  return lease.charges
    .filter((charge) => dueDay(charge) < today)
    .map((charge) => {
      const unlinked = lease.payments.filter(
        (payment) =>
          payment.chargeId === null &&
          charge.type === "RENT" &&
          payment.periodYear === charge.periodYear &&
          payment.periodMonth === charge.periodMonth,
      );
      const payments = [...charge.payments, ...unlinked].filter(
        (payment) => payment.currency === charge.currency,
      );
      const balanceCents = Math.max(
        0,
        charge.amountCents - chargePaidCents({ currency: charge.currency, payments }),
      );
      const completedDay = balanceCents > 0 ? today : completionDay(charge.amountCents, payments);
      return {
        currency: charge.currency,
        isRent: charge.type === "RENT",
        balanceCents,
        daysLate: daysBetween(dueDay(charge), completedDay),
      };
    });
}

function dueDay(charge: { dueDate: Date }): string {
  return charge.dueDate.toISOString().slice(0, 10);
}

function sumDays(rows: { daysLate: number }[]): number {
  return rows.reduce((sum, row) => sum + row.daysLate, 0);
}

function reasonsOf(rows: { reason: string | null }[]): string[] {
  return rows.flatMap((row) => (row.reason ? [row.reason] : []));
}

function completionDay(amountCents: number, payments: { amountCents: number; paidAt: Date }[]): string {
  const ordered = [...payments].sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
  let paid = 0;
  const completing = ordered.find((payment) => (paid += payment.amountCents) >= amountCents);
  return hoyEnLima(completing!.paidAt);
}

function sumCents(rows: Amount[]): number {
  return rows.reduce((sum, row) => sum + row.amountCents, 0);
}

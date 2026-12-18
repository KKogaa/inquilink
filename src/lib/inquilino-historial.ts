import { db } from "./db";
import { chargePaidCents, depositHeldCents, type Currency } from "./domain";
import { hoyEnLima } from "./sunat-pago";

export async function getTenantHistory(id: string) {
  const tenant = await db.tenant.findUnique({
    where: { id },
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
        where: { id: { not: tenant.id }, docType: tenant.docType, docNumber: tenant.docNumber },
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
  const rows = new Map<string, { onTime: number; lateDays: number[]; row: PaymentBehavior }>();
  const rowFor = (currency: string) => {
    let entry = rows.get(currency);
    if (!entry) {
      const row: PaymentBehavior = {
        currency: currency as Currency,
        dueCount: 0,
        onTimeCount: 0,
        onTimePercent: null,
        lateCount: 0,
        averageDaysLate: null,
        overdueDebtCents: 0,
        retainedCents: 0,
        refundedCents: 0,
        retainedReasons: [],
        refundedReasons: [],
      };
      entry = { onTime: 0, lateDays: [], row };
      rows.set(currency, entry);
    }
    return entry;
  };

  for (const lease of leases) {
    for (const charge of lease.charges) {
      const dueDay = charge.dueDate.toISOString().slice(0, 10);
      if (dueDay >= today) continue;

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
      const balance = Math.max(0, charge.amountCents - chargePaidCents({ currency: charge.currency, payments }));
      const entry = rowFor(charge.currency);
      entry.row.overdueDebtCents += balance;
      if (charge.type !== "RENT") continue;

      entry.row.dueCount += 1;
      const completedDay = balance > 0 ? today : completionDay(charge.amountCents, payments);
      const daysLate = daysBetween(dueDay, completedDay);
      if (daysLate > 0) entry.lateDays.push(daysLate);
      else entry.onTime += 1;
    }

    if (lease.status !== "ENDED") continue;
    for (const movement of lease.depositMovements) {
      const entry = rowFor(movement.currency);
      if (movement.type === "RETAINED") {
        entry.row.retainedCents += movement.amountCents;
        if (movement.reason) entry.row.retainedReasons.push(movement.reason);
      }
      if (movement.type === "REFUNDED") {
        entry.row.refundedCents += movement.amountCents;
        if (movement.reason) entry.row.refundedReasons.push(movement.reason);
      }
    }
  }

  return [...rows.keys()].sort().map((currency) => {
    const { onTime, lateDays, row } = rows.get(currency)!;
    const lateTotal = lateDays.reduce((sum, days) => sum + days, 0);
    return {
      ...row,
      onTimeCount: onTime,
      lateCount: lateDays.length,
      onTimePercent: row.dueCount > 0 ? Math.round((onTime / row.dueCount) * 100) : null,
      averageDaysLate: lateDays.length > 0 ? Math.round((lateTotal / lateDays.length) * 10) / 10 : null,
    };
  });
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

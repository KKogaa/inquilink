import { db } from "./db";
import { depositHeldCents, type Currency } from "./domain";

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

export function chargePaidCents(charge: { currency: string; payments: Amount[] }): number {
  return sumCents(charge.payments.filter((payment) => payment.currency === charge.currency));
}

function sumCents(rows: Amount[]): number {
  return rows.reduce((sum, row) => sum + row.amountCents, 0);
}

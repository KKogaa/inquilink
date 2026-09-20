import { db } from "./db";
import {
  assertSameProperty,
  chargeStatus,
  type ChargeStatus,
  type ChargeType,
  type Currency,
} from "./domain";
import { dueDateFor, type Period } from "./period";

/** Filtro de edificio: sin propertyId se ven todos. */
export type PropertyScope = { propertyId?: string };

export type LeaseRow = {
  leaseId: string;
  unitLabel: string;
  propertyId: string;
  propertyName: string;
  tenantName: string;
  currency: Currency;
  dueDate: Date;
  chargedCents: number;
  paidCents: number;
  status: ChargeStatus;
};

/** Cargos del periodo con lo pagado, un renglon por contrato activo. */
export async function getLeaseRowsForPeriod(
  period: Period,
  scope: PropertyScope = {},
  today = new Date(),
): Promise<LeaseRow[]> {
  const leases = await db.lease.findMany({
    where: {
      status: "ACTIVE",
      ...(scope.propertyId ? { unit: { propertyId: scope.propertyId } } : {}),
    },
    include: {
      unit: { include: { property: true } },
      tenant: true,
      charges: {
        where: { periodYear: period.year, periodMonth: period.month },
        include: { payments: true },
      },
    },
    orderBy: [{ unit: { property: { name: "asc" } } }, { unit: { label: "asc" } }],
  });

  return leases.map((lease) => {
    const chargedCents = lease.charges.reduce((sum, charge) => sum + charge.amountCents, 0);
    const paidCents = lease.charges.reduce(
      (sum, charge) => sum + charge.payments.reduce((acc, payment) => acc + payment.amountCents, 0),
      0,
    );
    const dueDate = lease.charges[0]?.dueDate ?? dueDateFor(period, lease.dueDay);

    return {
      leaseId: lease.id,
      unitLabel: lease.unit.label,
      propertyId: lease.unit.propertyId,
      propertyName: lease.unit.property.name,
      tenantName: lease.tenant.fullName,
      currency: lease.currency as Currency,
      dueDate,
      // Si el periodo aun no se genero, mostramos el alquiler pactado como referencia.
      chargedCents: chargedCents || lease.rentCents,
      paidCents,
      status: chargeStatus(chargedCents || lease.rentCents, paidCents, dueDate, today),
    };
  });
}

/** Edificios con su cantidad de unidades e inquilinos, para el selector del tablero. */
export async function getProperties() {
  return db.property.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { units: true, tenants: true } } },
  });
}

export async function getRecentPayments(limit = 10, scope: PropertyScope = {}) {
  return db.payment.findMany({
    take: limit,
    where: scope.propertyId ? { lease: { unit: { propertyId: scope.propertyId } } } : {},
    orderBy: { paidAt: "desc" },
    include: {
      lease: { include: { tenant: true, unit: { include: { property: true } } } },
    },
  });
}

/**
 * Crea el cargo de alquiler del periodo para cada contrato activo vigente.
 * Es idempotente: el unico [leaseId, type, periodo] evita duplicados.
 */
export async function generateRentCharges(
  period: Period,
  scope: PropertyScope = {},
): Promise<number> {
  const periodStart = new Date(Date.UTC(period.year, period.month - 1, 1));
  const periodEnd = new Date(Date.UTC(period.year, period.month, 0));

  const leases = await db.lease.findMany({
    where: {
      status: "ACTIVE",
      startDate: { lte: periodEnd },
      OR: [{ endDate: null }, { endDate: { gte: periodStart } }],
      ...(scope.propertyId ? { unit: { propertyId: scope.propertyId } } : {}),
    },
  });

  const type: ChargeType = "RENT";
  // SQLite no soporta `skipDuplicates`, asi que descartamos a mano los ya generados.
  const existing = await db.charge.findMany({
    where: {
      type,
      periodYear: period.year,
      periodMonth: period.month,
      leaseId: { in: leases.map((lease) => lease.id) },
    },
    select: { leaseId: true },
  });
  const alreadyCharged = new Set(existing.map((charge) => charge.leaseId));
  const pending = leases.filter((lease) => !alreadyCharged.has(lease.id));

  if (pending.length === 0) return 0;

  const result = await db.charge.createMany({
    data: pending.map((lease) => ({
      leaseId: lease.id,
      type,
      periodYear: period.year,
      periodMonth: period.month,
      dueDate: dueDateFor(period, lease.dueDay),
      amountCents: lease.rentCents,
      currency: lease.currency,
    })),
  });

  return result.count;
}

/**
 * Alta de contrato. Verifica que la unidad y el inquilino sean del mismo edificio:
 * la base no puede expresar esa regla, asi que vive aqui y todo alta debe pasar por esta funcion.
 */
export async function createLease(input: {
  unitId: string;
  tenantId: string;
  startDate: Date;
  endDate?: Date | null;
  rentCents: number;
  currency: Currency;
  dueDay: number;
  depositCents?: number;
  notes?: string | null;
}) {
  const [unit, tenant] = await Promise.all([
    db.unit.findUniqueOrThrow({ where: { id: input.unitId }, select: { propertyId: true } }),
    db.tenant.findUniqueOrThrow({ where: { id: input.tenantId }, select: { propertyId: true } }),
  ]);

  assertSameProperty(unit.propertyId, tenant.propertyId);

  return db.lease.create({
    data: {
      unitId: input.unitId,
      tenantId: input.tenantId,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      rentCents: input.rentCents,
      currency: input.currency,
      dueDay: input.dueDay,
      depositCents: input.depositCents ?? 0,
      notes: input.notes ?? null,
    },
  });
}

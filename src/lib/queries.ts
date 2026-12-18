import type { Charge, Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { whereCargo, whereContrato, whereEdificio, whereInquilino, wherePago, whereUnidad, type ContextoGrupo, type PropertyScope } from "./grupo";
import {
  assertSameProperty,
  chargePaidCents,
  chargeStatus,
  depositHeldCents,
  depositSettlement,
  depositState,
  leaseDatesOverlap,
  LeaseOverlapError,
  RecursoNoExisteError,
  rentaVigente,
  type ChargeStatus,
  type ChargeType,
  type Currency,
  type DepositSettlement,
  type DepositState,
} from "./domain";
import { dueDateFor, type Period } from "./period";

/** Hasta que #85/#86 muden sus importaciones; el tipo vive en grupo.ts. */
export type { PropertyScope };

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
  ctx: ContextoGrupo,
  period: Period,
  scope: PropertyScope = {},
  today = new Date(),
): Promise<LeaseRow[]> {
  const leases = await db.lease.findMany({
    where: {
      status: "ACTIVE",
      ...whereContrato(ctx, scope),
    },
    include: {
      unit: { include: { property: true } },
      tenant: true,
      rentChanges: true,
      charges: {
        where: { periodYear: period.year, periodMonth: period.month },
        include: { payments: true },
      },
    },
    orderBy: [{ unit: { property: { name: "asc" } } }, { unit: { label: "asc" } }],
  });

  return leases.map((lease) => {
    const chargedCents = lease.charges.reduce((sum, charge) => sum + charge.amountCents, 0);
    const paidCents = lease.charges.reduce((sum, charge) => sum + chargePaidCents(charge), 0);
    const dueDate = lease.charges[0]?.dueDate ?? dueDateFor(period, lease.dueDay);

    // Si el periodo aun no se genero, mostramos el alquiler vigente como referencia.
    const expectedCents = chargedCents || rentaVigente(lease, period);

    return {
      leaseId: lease.id,
      unitLabel: lease.unit.label,
      propertyId: lease.unit.propertyId,
      propertyName: lease.unit.property.name,
      tenantName: lease.tenant.fullName,
      currency: lease.currency as Currency,
      dueDate,
      chargedCents: expectedCents,
      paidCents,
      status: chargeStatus(expectedCents, paidCents, dueDate, today),
    };
  });
}

/** Edificios con su cantidad de unidades e inquilinos, para el selector del tablero. */
export async function getProperties(ctx: ContextoGrupo) {
  return db.property.findMany({
    where: whereEdificio(ctx),
    orderBy: { name: "asc" },
    include: { _count: { select: { units: true, tenants: true } } },
  });
}

export async function getRecentPayments(
  ctx: ContextoGrupo,
  limit = 10,
  scope: PropertyScope = {},
) {
  return db.payment.findMany({
    take: limit,
    where: wherePago(ctx, scope),
    orderBy: { paidAt: "desc" },
    include: {
      lease: { include: { tenant: true, unit: { include: { property: true } } } },
    },
  });
}

/** Contratos activos vigentes en el periodo que aun no tienen su cargo de alquiler. */
async function contratosSinCargoDeAlquiler(ctx: ContextoGrupo, period: Period, scope: PropertyScope) {
  const periodStart = new Date(Date.UTC(period.year, period.month - 1, 1));
  const periodEnd = new Date(Date.UTC(period.year, period.month, 0));

  const leases = await db.lease.findMany({
    where: {
      status: "ACTIVE",
      startDate: { lte: periodEnd },
      AND: [
        { OR: [{ endDate: null }, { endDate: { gte: periodStart } }] },
        whereContrato(ctx, scope),
      ],
    },
    include: { rentChanges: true },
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
  return leases.filter((lease) => !alreadyCharged.has(lease.id));
}

/** Cuantos cargos de alquiler crearia `generateRentCharges` para el periodo; no escribe. */
export async function contarCargosPorGenerar(
  ctx: ContextoGrupo,
  period: Period,
  scope: PropertyScope = {},
): Promise<number> {
  return (await contratosSinCargoDeAlquiler(ctx, period, scope)).length;
}

/**
 * Crea el cargo de alquiler del periodo para cada contrato activo vigente.
 * Es idempotente: el unico [leaseId, type, periodo] evita duplicados.
 */
export async function generateRentCharges(
  ctx: ContextoGrupo,
  period: Period,
  scope: PropertyScope = {},
): Promise<number> {
  const pending = await contratosSinCargoDeAlquiler(ctx, period, scope);
  if (pending.length === 0) return 0;
  const type: ChargeType = "RENT";

  return db.$transaction(async (tx) => {
    const charges = await tx.charge.createManyAndReturn({
      data: pending.map((lease) => ({
        leaseId: lease.id,
        type,
        periodYear: period.year,
        periodMonth: period.month,
        dueDate: dueDateFor(period, lease.dueDay),
        amountCents: rentaVigente(lease, period),
        currency: lease.currency,
      })),
    });

    await imputarPagosAdelantados(tx, charges);

    return charges.length;
  });
}

async function imputarPagosAdelantados(tx: Prisma.TransactionClient, charges: Charge[]) {
  for (const charge of charges) {
    await tx.payment.updateMany({
      where: {
        chargeId: null,
        leaseId: charge.leaseId,
        periodYear: charge.periodYear,
        periodMonth: charge.periodMonth,
        currency: charge.currency,
      },
      data: { chargeId: charge.id },
    });
  }
}

/**
 * Alta de contrato. Verifica que la unidad y el inquilino sean del mismo edificio:
 * la base no puede expresar esa regla, asi que vive aqui y todo alta debe pasar por esta funcion.
 */
export async function createLease(
  ctx: ContextoGrupo,
  input: NewLease,
  tx?: Prisma.TransactionClient,
): ReturnType<typeof insertLease> {
  return tx ? insertLease(ctx, input, tx) : db.$transaction((own) => insertLease(ctx, input, own));
}

type NewLease = {
  unitId: string;
  tenantId: string;
  startDate: Date;
  endDate?: Date | null;
  rentCents: number;
  currency: Currency;
  dueDay: number;
  depositCents?: number;
  advanceCents?: number;
  signedAt?: Date | null;
  noticeDays?: number;
  notes?: string | null;
};

async function insertLease(ctx: ContextoGrupo, input: NewLease, tx: Prisma.TransactionClient) {
  const unit = await tx.unit.findFirst({
    where: { id: input.unitId, ...whereUnidad(ctx) },
    select: { propertyId: true },
  });
  if (!unit) throw new RecursoNoExisteError("La unidad no existe");
  const tenant = await tx.tenant.findFirst({
    where: { id: input.tenantId, ...whereInquilino(ctx) },
    select: { propertyId: true },
  });
  if (!tenant) throw new RecursoNoExisteError("El inquilino no existe");

  assertSameProperty(unit.propertyId, tenant.propertyId);

  const active = await tx.lease.findMany({
    where: { unitId: input.unitId, status: "ACTIVE" },
    include: { tenant: true },
    orderBy: { startDate: "asc" },
  });
  const dates = { startDate: input.startDate, endDate: input.endDate ?? null };
  const clash = active.find((lease) => leaseDatesOverlap(lease, dates));
  if (clash) throw new LeaseOverlapError({ ...clash, tenantName: clash.tenant.fullName });

  return tx.lease.create({
    data: {
      unitId: input.unitId,
      tenantId: input.tenantId,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      rentCents: input.rentCents,
      currency: input.currency,
      dueDay: input.dueDay,
      depositCents: input.depositCents ?? 0,
      advanceCents: input.advanceCents ?? 0,
      signedAt: input.signedAt ?? null,
      noticeDays: input.noticeDays ?? 30,
      notes: input.notes ?? null,
    },
  });
}

/**
 * Alta de contrato con lo que se cobra el dia de la firma: la garantia entra al
 * ledger de custodia y el mes por adelantado se registra como pago del alquiler
 * del primer periodo, que es lo que realmente es.
 */
export async function startLease(ctx: ContextoGrupo, input: LeaseStart) {
  return db.$transaction((tx) => signLease(ctx, input, tx));
}

type LeaseStart = NewLease & {
  signedAt: Date;
  depositReceived?: boolean;
  advancePaid?: boolean;
  method?: string;
};

async function signLease(ctx: ContextoGrupo, input: LeaseStart, tx: Prisma.TransactionClient) {
  const lease = await createLease(ctx, input, tx);
  const period = { year: input.startDate.getUTCFullYear(), month: input.startDate.getUTCMonth() + 1 };
  const method = input.method ?? "TRANSFER";

  if (input.depositReceived && lease.depositCents > 0) {
    await tx.depositMovement.create({
      data: {
        leaseId: lease.id,
        type: "RECEIVED",
        occurredAt: input.signedAt,
        amountCents: lease.depositCents,
        currency: lease.currency,
        method,
        reason: "Garantia entregada a la firma del contrato",
      },
    });
  }

  if (input.advancePaid && lease.advanceCents > 0) {
    // El adelanto necesita el cargo del primer mes para imputarse contra el.
    const charge = await tx.charge.upsert({
      where: {
        leaseId_type_periodYear_periodMonth: {
          leaseId: lease.id,
          type: "RENT",
          periodYear: period.year,
          periodMonth: period.month,
        },
      },
      update: {},
      create: {
        leaseId: lease.id,
        type: "RENT",
        periodYear: period.year,
        periodMonth: period.month,
        dueDate: dueDateFor(period, lease.dueDay),
        amountCents: lease.rentCents,
        currency: lease.currency,
      },
    });

    await tx.payment.create({
      data: {
        leaseId: lease.id,
        chargeId: charge.id,
        paidAt: input.signedAt,
        amountCents: lease.advanceCents,
        currency: lease.currency,
        method,
        reference: "Mes adelantado (firma)",
      },
    });
  }

  return lease;
}

export type DepositRow = {
  leaseId: string;
  propertyId: string;
  propertyName: string;
  unitLabel: string;
  tenantName: string;
  currency: Currency;
  agreedCents: number;
  heldCents: number;
  advanceCents: number;
  advancePaidCents: number;
  debtCents: number;
  endDate: Date | null;
  noticeGivenAt: Date | null;
  movedOutAt: Date | null;
  state: DepositState;
  /** Solo cuando el inquilino ya se fue: cuanto devolver y cuanto retener. */
  settlement: DepositSettlement | null;
};

/**
 * Garantias y mes adelantado por contrato. Incluye los contratos terminados que
 * todavia tienen saldo en custodia: son justamente los que hay que devolver.
 */
export async function getDepositRows(
  ctx: ContextoGrupo,
  scope: PropertyScope = {},
): Promise<DepositRow[]> {
  const leases = await db.lease.findMany({
    where: {
      status: { in: ["ACTIVE", "PENDING", "ENDED"] },
      ...whereContrato(ctx, scope),
    },
    include: {
      unit: { include: { property: true } },
      tenant: true,
      depositMovements: true,
      charges: { include: { payments: true } },
    },
    orderBy: [{ unit: { property: { name: "asc" } } }, { unit: { label: "asc" } }],
  });

  const rows = leases.map((lease): DepositRow => {
    const heldCents = depositHeldCents(lease.depositMovements);

    // Deuda acumulada del contrato, no solo la del mes: es lo que la garantia cubre.
    const debtCents = lease.charges.reduce(
      (sum, charge) => sum + Math.max(0, charge.amountCents - chargePaidCents(charge)),
      0,
    );

    // El adelanto se imputa al alquiler del primer periodo del contrato.
    const firstPeriod = {
      year: lease.startDate.getUTCFullYear(),
      month: lease.startDate.getUTCMonth() + 1,
    };
    const firstCharge = lease.charges.find(
      (charge) =>
        charge.type === "RENT" &&
        charge.periodYear === firstPeriod.year &&
        charge.periodMonth === firstPeriod.month,
    );
    const advancePaidCents = Math.min(
      lease.advanceCents,
      firstCharge ? chargePaidCents(firstCharge) : 0,
    );

    const movedOut = lease.movedOutAt !== null;

    return {
      leaseId: lease.id,
      propertyId: lease.unit.propertyId,
      propertyName: lease.unit.property.name,
      unitLabel: lease.unit.label,
      tenantName: lease.tenant.fullName,
      currency: lease.currency as Currency,
      agreedCents: lease.depositCents,
      heldCents,
      advanceCents: lease.advanceCents,
      advancePaidCents,
      debtCents,
      endDate: lease.endDate,
      noticeGivenAt: lease.noticeGivenAt,
      movedOutAt: lease.movedOutAt,
      state: depositState({ agreedCents: lease.depositCents, heldCents, movedOut }),
      settlement: movedOut
        ? depositSettlement({
            heldCents,
            debtCents,
            endDate: lease.endDate,
            noticeDays: lease.noticeDays,
            noticeGivenAt: lease.noticeGivenAt,
            movedOutAt: lease.movedOutAt,
          })
        : null,
    };
  });

  // Un contrato terminado y ya liquidado no aporta nada al tablero.
  return rows.filter((row) => row.state !== "SETTLED");
}

export type TotalCargosMoneda = { currency: Currency; cargadoCents: number; pagadoCents: number };

/**
 * Una pagina de cargos (periodo mas reciente primero) con lo pagado y su estado, y los totales del
 * filtro completo por moneda, para la herramienta MCP. Nunca mezcla monedas en un total.
 */
export async function listarCargos(
  ctx: ContextoGrupo,
  {
    scope = {},
    contratoId,
    periodo,
    limite,
    desplazamiento,
    hoy = new Date(),
  }: {
    scope?: PropertyScope;
    contratoId?: string;
    periodo?: Period;
    limite: number;
    desplazamiento: number;
    hoy?: Date;
  },
) {
  const cargos = await db.charge.findMany({
    where: {
      ...whereCargo(ctx, scope),
      ...(contratoId ? { leaseId: contratoId } : {}),
      ...(periodo ? { periodYear: periodo.year, periodMonth: periodo.month } : {}),
    },
    orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }, { id: "asc" }],
    include: {
      payments: { select: { currency: true, amountCents: true } },
      lease: {
        select: {
          id: true,
          tenant: { select: { fullName: true } },
          unit: { select: { label: true, property: { select: { id: true, name: true } } } },
        },
      },
    },
  });

  const filas = cargos.map((cargo) => {
    const pagadoCents = chargePaidCents(cargo);
    return { ...cargo, pagadoCents, estado: chargeStatus(cargo.amountCents, pagadoCents, cargo.dueDate, hoy) };
  });

  const totales: TotalCargosMoneda[] = [...Map.groupBy(filas, (fila) => fila.currency as Currency)].map(
    ([currency, grupo]) => ({
      currency,
      cargadoCents: grupo.reduce((suma, fila) => suma + fila.amountCents, 0),
      pagadoCents: grupo.reduce((suma, fila) => suma + fila.pagadoCents, 0),
    }),
  );

  return { filas: filas.slice(desplazamiento, desplazamiento + limite), total: filas.length, totales };
}

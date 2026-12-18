/** Datos de ejemplo para desarrollo: `npm run db:seed`. */
import { db } from "../src/lib/db";
import { resolverGrupo, type ContextoGrupo } from "../src/lib/grupo";
import { parseAmountToCents } from "../src/lib/money";
import { generateRentCharges, startLease } from "../src/lib/queries";
import { addMonths, currentPeriod } from "../src/lib/period";

type UnitSeed = { label: string; floor: number; bedrooms: number; area: number };
type TenantSeed = { fullName: string; docType: string; docNumber: string; phone?: string };
type LeaseSeed = {
  unit: string;
  tenant: string;
  rent: string;
  currency: "PEN" | "USD";
  dueDay: number;
  /** Por defecto se firma con un mes de garantia y un mes adelantado, ya cobrados. */
  depositReceived?: boolean;
  advancePaid?: boolean;
};

/** Cada edificio trae su propio padron de inquilinos y sus contratos. */
const BUILDINGS: {
  property: { name: string; address: string; district: string };
  units: UnitSeed[];
  tenants: TenantSeed[];
  leases: LeaseSeed[];
}[] = [
  {
    property: { name: "Edificio Los Olivos", address: "Av. Arequipa 1234", district: "Miraflores" },
    units: [
      { label: "101", floor: 1, bedrooms: 2, area: 68 },
      { label: "202", floor: 2, bedrooms: 3, area: 85 },
      { label: "303", floor: 3, bedrooms: 1, area: 42 },
    ],
    tenants: [
      { fullName: "Maria Quispe", docType: "DNI", docNumber: "45678912", phone: "999111222" },
      { fullName: "Jorge Ramirez", docType: "DNI", docNumber: "10293847", phone: "988222333" },
      { fullName: "Andina Servicios SAC", docType: "RUC", docNumber: "20512345678" },
    ],
    leases: [
      { unit: "101", tenant: "45678912", rent: "1800.00", currency: "PEN", dueDay: 5 },
      { unit: "202", tenant: "10293847", rent: "2400.00", currency: "PEN", dueDay: 1 },
      // Firmo pero todavia no entrega la garantia: sale como "Por recibir".
      {
        unit: "303",
        tenant: "20512345678",
        rent: "650.00",
        currency: "USD",
        dueDay: 10,
        depositReceived: false,
      },
    ],
  },
  {
    property: { name: "Residencial San Borja", address: "Av. Aviacion 2890", district: "San Borja" },
    units: [
      { label: "A-201", floor: 2, bedrooms: 2, area: 72 },
      { label: "A-402", floor: 4, bedrooms: 3, area: 96 },
    ],
    tenants: [
      { fullName: "Lucia Fernandez", docType: "DNI", docNumber: "70654321", phone: "977333444" },
      { fullName: "Carlos Mendoza", docType: "CE", docNumber: "001234567", phone: "966444555" },
    ],
    leases: [
      { unit: "A-201", tenant: "70654321", rent: "2100.00", currency: "PEN", dueDay: 3 },
      { unit: "A-402", tenant: "001234567", rent: "900.00", currency: "USD", dueDay: 15 },
    ],
  },
];

function createUnitWithoutLease(propertyId: string) {
  return db.unit.create({ data: { propertyId, label: "404", floor: 4, bedrooms: 2, area: 60 } });
}

/**
 * Un contrato que ya termino, con la garantia todavia en custodia: es el caso que
 * el tablero tiene que recordar, porque el inquilino se fue en fecha y hay que
 * devolverle la plata.
 */
async function seedPastLease(ctx: ContextoGrupo) {
  const { grupoId } = ctx;
  const property = await db.property.findFirstOrThrow({ where: { grupoId }, orderBy: { name: "asc" } });
  const unit = await createUnitWithoutLease(property.id);
  const tenant = await db.tenant.create({
    data: {
      propertyId: property.id,
      fullName: "Rosa Chavez",
      docType: "DNI",
      docNumber: "44556677",
      phone: "955666777",
    },
  });

  const rentCents = parseAmountToCents("1600.00");
  const lease = await startLease(ctx, {
    unitId: unit.id,
    tenantId: tenant.id,
    startDate: new Date(Date.UTC(new Date().getFullYear() - 1, 0, 1)),
    signedAt: new Date(Date.UTC(new Date().getFullYear() - 1, 0, 1)),
    endDate: new Date(Date.UTC(new Date().getFullYear(), 7, 31)),
    rentCents,
    currency: "PEN",
    dueDay: 5,
    depositCents: rentCents,
    advanceCents: rentCents,
    depositReceived: true,
    advancePaid: true,
  });

  // Aviso con mas de 30 dias y entrego la unidad el ultimo dia del contrato.
  await db.lease.update({
    where: { id: lease.id },
    data: {
      status: "ENDED",
      noticeGivenAt: new Date(Date.UTC(new Date().getFullYear(), 6, 15)),
      movedOutAt: new Date(Date.UTC(new Date().getFullYear(), 7, 31)),
    },
  });
}

async function main() {
  const userId = process.env.SEED_USER_ID;
  if (!userId) {
    throw new Error("Define SEED_USER_ID con el id de usuario de Clerk (user_...): el seed carga su grupo personal.");
  }
  const { grupoId, rol } = await resolverGrupo(userId, null, null);
  const ctx: ContextoGrupo = { userId, email: null, grupoId, rol, legado: false };

  // Solo se limpia el grupo de esa cuenta; los demas grupos no se tocan.
  const delGrupo = { property: { grupoId } };
  await db.depositMovement.deleteMany({ where: { lease: { unit: delGrupo } } });
  await db.payment.deleteMany({ where: { lease: { unit: delGrupo } } });
  await db.charge.deleteMany({ where: { lease: { unit: delGrupo } } });
  await db.lease.deleteMany({ where: { unit: delGrupo } });
  await db.tenant.deleteMany({ where: delGrupo });
  await db.unit.deleteMany({ where: delGrupo });
  await db.property.deleteMany({ where: { grupoId } });

  const startDate = new Date(Date.UTC(new Date().getFullYear(), 0, 1));

  for (const building of BUILDINGS) {
    const property = await db.property.create({
      data: {
        ...building.property,
        grupoId,
        units: { create: building.units },
        tenants: { create: building.tenants },
      },
      include: { units: true, tenants: true },
    });

    const unitByLabel = new Map(property.units.map((unit) => [unit.label, unit]));
    const tenantByDoc = new Map(property.tenants.map((tenant) => [tenant.docNumber, tenant]));

    for (const lease of building.leases) {
      const rentCents = parseAmountToCents(lease.rent);
      // startLease valida que unidad e inquilino sean del mismo edificio y registra
      // lo que se cobra el dia de la firma: garantia en custodia y mes adelantado.
      await startLease(ctx, {
        unitId: unitByLabel.get(lease.unit)!.id,
        tenantId: tenantByDoc.get(lease.tenant)!.id,
        startDate,
        signedAt: startDate,
        rentCents,
        currency: lease.currency,
        dueDay: lease.dueDay,
        depositCents: rentCents,
        advanceCents: rentCents,
        depositReceived: lease.depositReceived ?? true,
        advancePaid: lease.advancePaid ?? true,
      });
    }
  }

  await seedPastLease(ctx);

  const period = currentPeriod();
  await generateRentCharges(ctx, addMonths(period, -1));
  await generateRentCharges(ctx, period);

  // Un pago completo, uno parcial y uno en el otro edificio, para ver los estados.
  const charges = await db.charge.findMany({
    where: { periodYear: period.year, periodMonth: period.month, lease: { unit: delGrupo } },
    include: { lease: { include: { unit: true } } },
    orderBy: { amountCents: "desc" },
  });

  const paymentPlan: { charge: (typeof charges)[number]; ratio: number; method: string }[] = [
    charges[0] && { charge: charges[0], ratio: 1, method: "TRANSFER" },
    charges[1] && { charge: charges[1], ratio: 0.5, method: "YAPE" },
    charges[2] && { charge: charges[2], ratio: 1, method: "DEPOSIT" },
  ].filter(Boolean) as { charge: (typeof charges)[number]; ratio: number; method: string }[];

  for (const { charge, ratio, method } of paymentPlan) {
    await db.payment.create({
      data: {
        leaseId: charge.leaseId,
        chargeId: charge.id,
        paidAt: new Date(),
        amountCents: Math.round(charge.amountCents * ratio),
        currency: charge.currency,
        method,
        reference: method === "TRANSFER" ? "OP-000123" : null,
      },
    });
  }

  const [properties, units, tenants, leases, deposits] = await Promise.all([
    db.property.count({ where: { grupoId } }),
    db.unit.count({ where: delGrupo }),
    db.tenant.count({ where: delGrupo }),
    db.lease.count({ where: { unit: delGrupo } }),
    db.depositMovement.count({ where: { lease: { unit: delGrupo } } }),
  ]);
  console.log(
    `Seed listo: ${properties} edificios, ${units} unidades, ${tenants} inquilinos, ` +
      `${leases} contratos, ${deposits} movimientos de garantia.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

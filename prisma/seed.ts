/** Datos de ejemplo para desarrollo: `npm run db:seed`. */
import { db } from "../src/lib/db";
import { parseAmountToCents } from "../src/lib/money";
import { createLease, generateRentCharges } from "../src/lib/queries";
import { addMonths, currentPeriod } from "../src/lib/period";

type UnitSeed = { label: string; floor: number; bedrooms: number; area: number };
type TenantSeed = { fullName: string; docType: string; docNumber: string; phone?: string };
type LeaseSeed = {
  unit: string;
  tenant: string;
  rent: string;
  currency: "PEN" | "USD";
  dueDay: number;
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
      { unit: "303", tenant: "20512345678", rent: "650.00", currency: "USD", dueDay: 10 },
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

async function main() {
  await db.payment.deleteMany();
  await db.charge.deleteMany();
  await db.lease.deleteMany();
  await db.tenant.deleteMany();
  await db.unit.deleteMany();
  await db.property.deleteMany();

  const startDate = new Date(Date.UTC(new Date().getFullYear(), 0, 1));

  for (const building of BUILDINGS) {
    const property = await db.property.create({
      data: {
        ...building.property,
        units: { create: building.units },
        tenants: { create: building.tenants },
      },
      include: { units: true, tenants: true },
    });

    const unitByLabel = new Map(property.units.map((unit) => [unit.label, unit]));
    const tenantByDoc = new Map(property.tenants.map((tenant) => [tenant.docNumber, tenant]));

    for (const lease of building.leases) {
      // createLease valida que unidad e inquilino sean del mismo edificio.
      await createLease({
        unitId: unitByLabel.get(lease.unit)!.id,
        tenantId: tenantByDoc.get(lease.tenant)!.id,
        startDate,
        rentCents: parseAmountToCents(lease.rent),
        currency: lease.currency,
        dueDay: lease.dueDay,
        depositCents: parseAmountToCents(lease.rent),
      });
    }
  }

  const period = currentPeriod();
  await generateRentCharges(addMonths(period, -1));
  await generateRentCharges(period);

  // Un pago completo, uno parcial y uno en el otro edificio, para ver los estados.
  const charges = await db.charge.findMany({
    where: { periodYear: period.year, periodMonth: period.month },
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

  const [properties, units, tenants, leases] = await Promise.all([
    db.property.count(),
    db.unit.count(),
    db.tenant.count(),
    db.lease.count(),
  ]);
  console.log(
    `Seed listo: ${properties} edificios, ${units} unidades, ${tenants} inquilinos, ${leases} contratos.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

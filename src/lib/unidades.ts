import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { whereEdificio, whereUnidad, type ContextoGrupo, type PropertyScope } from "./grupo";
import { rentaVigente, type Currency, type RentTerms } from "./domain";
import { currentPeriod, type Period } from "./period";

const textoOpcional = z
  .string()
  .trim()
  .default("")
  .transform((value) => value || null);

function numeroOpcional(schema: z.ZodNumber) {
  return textoOpcional
    .transform((value) => (value === null ? null : Number(value)))
    .pipe(schema.nullable());
}

export const unitSchema = z.object({
  label: z.string().trim().min(1, "Ingresa el nombre o numero de la unidad"),
  floor: numeroOpcional(z.int("El piso debe ser un numero entero")),
  bedrooms: numeroOpcional(
    z.int("Los dormitorios deben ser un numero entero").min(0, "No puede ser negativo"),
  ),
  area: numeroOpcional(
    z.number("El area debe ser un numero, por ejemplo 68.5").positive("Debe ser mayor que cero"),
  ),
  notes: textoOpcional,
});

export type UnitInput = z.infer<typeof unitSchema>;

export type UnitResult = { ok: true } | { ok: false; error: string; field?: "label" };

export function listUnits(ctx: ContextoGrupo, propertyId: string) {
  return db.unit.findMany({
    where: whereUnidad(ctx, { propertyId }),
    orderBy: { label: "asc" },
  });
}

/** La unidad con sus contratos (el mas reciente primero) y sus ultimos pagos; null si no es de ese edificio. */
export async function getUnitDetail(ctx: ContextoGrupo, propertyId: string, unitId: string) {
  const unit = await db.unit.findFirst({
    where: { id: unitId, ...whereUnidad(ctx, { propertyId }) },
    include: {
      property: { select: { id: true, name: true } },
      leases: {
        orderBy: { startDate: "desc" },
        include: {
          tenant: { select: { id: true, fullName: true } },
          rentChanges: true,
          depositMovements: true,
        },
      },
    },
  });
  if (!unit) return null;

  const recentPayments = await db.payment.findMany({
    where: { lease: { unitId } },
    orderBy: { paidAt: "desc" },
    take: RECENT_PAYMENTS,
    include: { lease: { select: { tenant: { select: { fullName: true } } } } },
  });

  return { unit, recentPayments };
}

export type UnitDetail = NonNullable<Awaited<ReturnType<typeof getUnitDetail>>>;

const RECENT_PAYMENTS = 6;

export type OcupacionUnidad =
  | { estado: "OCUPADA"; tenantName: string; rentCents: number; currency: Currency; dueDay: number }
  | { estado: "VACANTE"; desde: Period | null; ultimaRentaCents: number | null; currency: Currency | null };

type ContratoOcupacion = RentTerms & {
  status: string;
  currency: string;
  dueDay: number;
  endDate: Date | null;
  movedOutAt: Date | null;
  tenant: { fullName: string };
};

function periodoDe(date: Date): Period {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

function finDe(lease: ContratoOcupacion): Date | null {
  return lease.movedOutAt ?? lease.endDate;
}

/** Ocupada si hay un contrato ACTIVE; si no, vacante desde el fin del ultimo contrato (si lo hubo). */
export function ocupacionDe(leases: ContratoOcupacion[], hoy: Period = currentPeriod()): OcupacionUnidad {
  const activo = leases.find((lease) => lease.status === "ACTIVE");
  if (activo) {
    return {
      estado: "OCUPADA",
      tenantName: activo.tenant.fullName,
      rentCents: rentaVigente(activo, hoy),
      currency: activo.currency as Currency,
      dueDay: activo.dueDay,
    };
  }

  const [ultimo] = leases
    .filter((lease) => lease.status !== "PENDING" && finDe(lease))
    .sort((a, b) => finDe(b)!.getTime() - finDe(a)!.getTime());
  if (!ultimo) return { estado: "VACANTE", desde: null, ultimaRentaCents: null, currency: null };

  const desde = periodoDe(finDe(ultimo)!);
  return {
    estado: "VACANTE",
    desde,
    ultimaRentaCents: rentaVigente(ultimo, desde),
    currency: ultimo.currency as Currency,
  };
}

/** Unidades del edificio en orden natural (2, 10, 101) con su ocupacion derivada de los contratos. */
export async function listUnitsWithOccupancy(ctx: ContextoGrupo, scope: PropertyScope) {
  const units = await db.unit.findMany({
    where: whereUnidad(ctx, scope),
    include: { leases: { include: { tenant: { select: { fullName: true } }, rentChanges: true } } },
  });
  return units
    .map(({ leases, ...unit }) => ({ ...unit, ocupacion: ocupacionDe(leases) }))
    .sort((a, b) => a.label.localeCompare(b.label, "es", { numeric: true }));
}

export function createUnit(
  ctx: ContextoGrupo,
  propertyId: string,
  data: UnitInput,
): Promise<UnitResult> {
  return saveUnit(async () => {
    const edificio = await db.property.findFirst({
      where: whereEdificio(ctx, { propertyId }),
      select: { id: true },
    });
    if (!edificio) return EDIFICIO_NO_EXISTE;

    await db.unit.create({ data: { propertyId: edificio.id, ...data } });
    return { ok: true };
  });
}

export function updateUnit(ctx: ContextoGrupo, id: string, data: UnitInput): Promise<UnitResult> {
  return saveUnit(async () => {
    const { count } = await db.unit.updateMany({ where: { id, ...whereUnidad(ctx) }, data });
    return count > 0 ? { ok: true } : UNIDAD_NO_EXISTE;
  });
}

export async function deleteUnit(ctx: ContextoGrupo, id: string): Promise<UnitResult> {
  const alcance = { id, ...whereUnidad(ctx) };
  const { count } = await db.unit.deleteMany({ where: { AND: [alcance, { leases: { none: {} } }] } });
  if (count > 0) return { ok: true };

  const exists = await db.unit.findFirst({ where: alcance, select: { id: true } });
  return exists ? { ok: false, error: "No se puede eliminar: la unidad tiene contratos" } : UNIDAD_NO_EXISTE;
}

const EDIFICIO_NO_EXISTE: UnitResult = { ok: false, error: "El edificio no existe" };
const UNIDAD_NO_EXISTE: UnitResult = { ok: false, error: "La unidad no existe" };

const SAVE_ERRORS: Partial<Record<string, Extract<UnitResult, { ok: false }>>> = {
  P2002: {
    ok: false,
    field: "label",
    error: "Ya existe una unidad con ese nombre en este edificio",
  },
  P2003: { ok: false, error: "El edificio no existe" },
};

async function saveUnit(write: () => Promise<UnitResult>): Promise<UnitResult> {
  try {
    return await write();
  } catch (error) {
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "";
    const failure = SAVE_ERRORS[code];
    if (!failure) throw error;
    return failure;
  }
}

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

export const MAX_UNIDADES_MASIVAS = 200;
export const MAX_POR_PISO = 99;
const MAX_PISO = 99;

const entero = (mensaje: string) =>
  z.coerce.number(mensaje).pipe(z.int(mensaje).min(1, "Debe ser al menos 1"));

export const bulkUnitsSchema = z
  .object({
    desde: entero("El piso inicial debe ser un numero entero").pipe(
      z.number().max(MAX_PISO, `El piso no puede pasar de ${MAX_PISO}`),
    ),
    hasta: entero("El piso final debe ser un numero entero").pipe(
      z.number().max(MAX_PISO, `El piso no puede pasar de ${MAX_PISO}`),
    ),
    porPiso: entero("Las unidades por piso deben ser un numero entero").pipe(
      z.number().max(MAX_POR_PISO, `Maximo ${MAX_POR_PISO} unidades por piso`),
    ),
  })
  .refine((v) => v.desde <= v.hasta, {
    path: ["desde"],
    message: "El piso inicial no puede ser mayor que el final",
  })
  .refine((v) => (v.hasta - v.desde + 1) * v.porPiso <= MAX_UNIDADES_MASIVAS, {
    path: ["porPiso"],
    message: `Maximo ${MAX_UNIDADES_MASIVAS} unidades a la vez`,
  });

export type BulkUnitsInput = z.infer<typeof bulkUnitsSchema>;

export type BulkUnitRow = { label: string; floor: number; exists: boolean };

export type BulkUnitsResult =
  | { ok: true; created: number; skipped: number }
  | { ok: false; error: string };

/** Etiquetas piso*100+n, de la mas baja a la mas alta. */
export function bulkUnitLabels({ desde, hasta, porPiso }: BulkUnitsInput) {
  const floors = Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i);
  return floors.flatMap((floor) =>
    Array.from({ length: porPiso }, (_, i) => ({ label: String(floor * 100 + i + 1), floor })),
  );
}

async function edificioDelGrupo(ctx: ContextoGrupo, propertyId: string) {
  return db.property.findFirst({ where: whereEdificio(ctx, { propertyId }), select: { id: true } });
}

/** null si el edificio no existe en el grupo. */
export async function previewUnitsBulk(
  ctx: ContextoGrupo,
  propertyId: string,
  input: BulkUnitsInput,
): Promise<BulkUnitRow[] | null> {
  const edificio = await edificioDelGrupo(ctx, propertyId);
  if (!edificio) return null;

  const existing = await db.unit.findMany({ where: { propertyId: edificio.id }, select: { label: true } });
  const taken = new Set(existing.map((unit) => unit.label));
  return bulkUnitLabels(input).map((row) => ({ ...row, exists: taken.has(row.label) }));
}

export async function createUnitsBulk(
  ctx: ContextoGrupo,
  propertyId: string,
  input: BulkUnitsInput,
): Promise<BulkUnitsResult> {
  const edificio = await edificioDelGrupo(ctx, propertyId);
  if (!edificio) return EDIFICIO_NO_EXISTE;

  try {
    return await db.$transaction(async (tx) => {
      const existing = await tx.unit.findMany({ where: { propertyId: edificio.id }, select: { label: true } });
      const taken = new Set(existing.map((unit) => unit.label));
      const all = bulkUnitLabels(input);
      const rows = all.filter((row) => !taken.has(row.label));
      await tx.unit.createMany({ data: rows.map((row) => ({ propertyId: edificio.id, ...row })) });
      return { ok: true as const, created: rows.length, skipped: all.length - rows.length };
    });
  } catch (error) {
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "";
    if (code === "P2002") {
      return { ok: false, error: "Otra unidad con ese nombre se creo mientras tanto. Vuelve a revisar" };
    }
    if (code === "P2003") return EDIFICIO_NO_EXISTE;
    throw error;
  }
}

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
  const vacia = { leases: { none: {} }, photos: { none: {} }, maintenanceOrders: { none: {} } };
  const { count } = await db.unit.deleteMany({ where: { AND: [alcance, vacia] } });
  if (count > 0) return { ok: true };

  const unit = await db.unit.findFirst({ where: alcance, select: { _count: { select: { leases: true } } } });
  if (!unit) return UNIDAD_NO_EXISTE;
  return unit._count.leases > 0
    ? { ok: false, error: "No se puede eliminar: la unidad tiene contratos" }
    : { ok: false, error: "Borra antes sus fotos y reparaciones" };
}

const EDIFICIO_NO_EXISTE = { ok: false, error: "El edificio no existe" } as const;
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

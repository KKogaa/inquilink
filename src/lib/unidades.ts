import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";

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

export function listUnits(propertyId: string) {
  return db.unit.findMany({ where: { propertyId }, orderBy: { label: "asc" } });
}

/** La unidad con sus contratos (el mas reciente primero) y sus ultimos pagos; null si no es de ese edificio. */
export async function getUnitDetail(propertyId: string, unitId: string) {
  const unit = await db.unit.findFirst({
    where: { id: unitId, propertyId },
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

export function createUnit(propertyId: string, data: UnitInput): Promise<UnitResult> {
  return saveUnit(() => db.unit.create({ data: { propertyId, ...data } }));
}

export function updateUnit(id: string, data: UnitInput): Promise<UnitResult> {
  return saveUnit(() => db.unit.update({ where: { id }, data }));
}

export async function deleteUnit(id: string): Promise<UnitResult> {
  const { count } = await db.unit.deleteMany({ where: { id, leases: { none: {} } } });
  if (count > 0) return { ok: true };

  const exists = await db.unit.findUnique({ where: { id }, select: { id: true } });
  return {
    ok: false,
    error: exists ? "No se puede eliminar: la unidad tiene contratos" : "La unidad no existe",
  };
}

const SAVE_ERRORS: Partial<Record<string, Extract<UnitResult, { ok: false }>>> = {
  P2002: {
    ok: false,
    field: "label",
    error: "Ya existe una unidad con ese nombre en este edificio",
  },
  P2003: { ok: false, error: "El edificio no existe" },
  P2025: { ok: false, error: "La unidad no existe" },
};

async function saveUnit(write: () => Promise<unknown>): Promise<UnitResult> {
  try {
    await write();
    return { ok: true };
  } catch (error) {
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "";
    const failure = SAVE_ERRORS[code];
    if (!failure) throw error;
    return failure;
  }
}

import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import type { TenantInput } from "./domain";
import type { PropertyScope } from "./queries";

export type TenantResult = { ok: true } | { ok: false; error: string };

const DUPLICATE_ERROR = "Ya existe un inquilino con ese documento en este edificio";

/** Padron agrupado por edificio; incluye los edificios sin inquilinos. */
export async function getTenantRosters(scope: PropertyScope = {}) {
  return db.property.findMany({
    where: scope.propertyId ? { id: scope.propertyId } : {},
    orderBy: { name: "asc" },
    include: {
      tenants: { orderBy: { fullName: "asc" }, include: { _count: { select: { leases: true } } } },
    },
  });
}

export async function getTenant(id: string) {
  return db.tenant.findUnique({
    where: { id },
    include: { property: true, _count: { select: { leases: true } } },
  });
}

export async function createTenant(propertyId: string, input: TenantInput): Promise<TenantResult> {
  return saveTenant(() => db.tenant.create({ data: { propertyId, ...toData(input) } }));
}

/** El edificio no se cambia: sus contratos quedarian cruzando edificios. */
export async function updateTenant(id: string, input: TenantInput): Promise<TenantResult> {
  return saveTenant(() => db.tenant.update({ where: { id }, data: toData(input) }));
}

/** Un inquilino con contratos (vigentes o terminados) no se borra: se perderia el historial. */
export async function deleteTenant(id: string): Promise<TenantResult> {
  // La condicion va en el mismo borrado para que no se cuele un contrato entre medias.
  const { count } = await db.tenant.deleteMany({ where: { id, leases: { none: {} } } });
  if (count > 0) return { ok: true };

  const exists = await db.tenant.findUnique({ where: { id }, select: { id: true } });
  return {
    ok: false,
    error: exists ? "No se puede eliminar: el inquilino tiene contratos" : "El inquilino no existe",
  };
}

function toData({ phone, email, notes, ...required }: TenantInput) {
  return { ...required, phone: phone || null, email: email || null, notes: notes || null };
}

const SAVE_ERRORS: Partial<Record<string, string>> = {
  P2002: DUPLICATE_ERROR,
  P2003: "El edificio no existe",
  P2025: "El inquilino no existe",
};

/** La unicidad la garantiza la base; aqui solo se traduce el rechazo. */
async function saveTenant(write: () => Promise<unknown>): Promise<TenantResult> {
  try {
    await write();
    return { ok: true };
  } catch (error) {
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "";
    const message = SAVE_ERRORS[code];
    if (!message) throw error;
    return { ok: false, error: message };
  }
}

import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import type { TenantInput } from "./domain";
import { whereEdificio, whereInquilino, type ContextoGrupo, type PropertyScope } from "./grupo";

export type TenantResult = { ok: true } | { ok: false; error: string };

const DUPLICATE_ERROR = "Ya existe un inquilino con ese documento en este edificio";

export async function getTenantRosters(ctx: ContextoGrupo, scope: PropertyScope = {}) {
  return db.property.findMany({
    where: whereEdificio(ctx, scope),
    orderBy: { name: "asc" },
    include: {
      tenants: { orderBy: { fullName: "asc" }, include: { _count: { select: { leases: true } } } },
    },
  });
}

export async function getTenant(ctx: ContextoGrupo, id: string) {
  return db.tenant.findFirst({
    where: { id, ...whereInquilino(ctx) },
    include: { property: true, _count: { select: { leases: true } } },
  });
}

export async function createTenant(
  ctx: ContextoGrupo,
  propertyId: string,
  input: TenantInput,
): Promise<TenantResult> {
  const edificio = await db.property.findFirst({
    where: whereEdificio(ctx, { propertyId }),
    select: { id: true },
  });
  if (!edificio) return { ok: false, error: "El edificio no existe" };

  return saveTenant(() => db.tenant.create({ data: { propertyId: edificio.id, ...toData(input) } }));
}

export async function updateTenant(
  ctx: ContextoGrupo,
  id: string,
  input: TenantInput,
): Promise<TenantResult> {
  return saveTenant(async () => {
    const { count } = await db.tenant.updateMany({
      where: { id, ...whereInquilino(ctx) },
      data: toData(input),
    });
    return count > 0;
  });
}

export async function deleteTenant(ctx: ContextoGrupo, id: string): Promise<TenantResult> {
  const { count } = await db.tenant.deleteMany({
    where: { id, leases: { none: {} }, ...whereInquilino(ctx) },
  });
  if (count > 0) return { ok: true };

  const exists = await db.tenant.findFirst({
    where: { id, ...whereInquilino(ctx) },
    select: { id: true },
  });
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

async function saveTenant(write: () => Promise<unknown>): Promise<TenantResult> {
  try {
    if ((await write()) === false) return { ok: false, error: SAVE_ERRORS.P2025! };
    return { ok: true };
  } catch (error) {
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "";
    const message = SAVE_ERRORS[code];
    if (!message) throw error;
    return { ok: false, error: message };
  }
}

import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { rolSchema, type Rol } from "./domain";

export type ContextoGrupo = {
  userId: string;
  email: string | null;
  grupoId: string;
  rol: Rol;
  /** Solo hasta #88: la cuenta esta en INQUILINK_ALLOWED_EMAILS y ve las filas sin grupo. */
  legado: boolean;
};

export type PropertyScope = { propertyId?: string };

/** El unico lugar con la regla de filas sin grupo. #88 lo deja en { grupoId: ctx.grupoId }. */
export function filtroGrupo(
  ctx: ContextoGrupo,
): { grupoId: string } | { OR: [{ grupoId: string }, { grupoId: null }] } {
  if (ctx.legado) return { OR: [{ grupoId: ctx.grupoId }, { grupoId: null }] };
  return { grupoId: ctx.grupoId };
}

export function whereEdificio(
  ctx: ContextoGrupo,
  scope: PropertyScope = {},
): Prisma.PropertyWhereInput {
  const { propertyId } = scope;
  return propertyId ? { AND: [filtroGrupo(ctx), { id: propertyId }] } : filtroGrupo(ctx);
}

export function whereUnidad(ctx: ContextoGrupo, scope: PropertyScope = {}): Prisma.UnitWhereInput {
  return { property: whereEdificio(ctx, scope) };
}

export function whereInquilino(
  ctx: ContextoGrupo,
  scope: PropertyScope = {},
): Prisma.TenantWhereInput {
  return { property: whereEdificio(ctx, scope) };
}

export function whereContrato(
  ctx: ContextoGrupo,
  scope: PropertyScope = {},
): Prisma.LeaseWhereInput {
  return { unit: whereUnidad(ctx, scope) };
}

export function whereCargo(ctx: ContextoGrupo, scope: PropertyScope = {}): Prisma.ChargeWhereInput {
  return { lease: whereContrato(ctx, scope) };
}

export function wherePago(ctx: ContextoGrupo, scope: PropertyScope = {}): Prisma.PaymentWhereInput {
  return { lease: whereContrato(ctx, scope) };
}

export function whereGarantia(
  ctx: ContextoGrupo,
  scope: PropertyScope = {},
): Prisma.DepositMovementWhereInput {
  return { lease: whereContrato(ctx, scope) };
}

type Resolucion = { grupoId: string; rol: Rol };

function nombreDelGrupo(email: string | null, nombre: string | null): string {
  return nombre?.trim() || email?.split("@")[0] || "Mi grupo";
}

/** El grupo activo guardado si la cuenta sigue siendo miembro; si no, su membresia mas antigua. */
async function grupoExistente(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<Resolucion | null> {
  const usuario = await tx.usuario.findUnique({ where: { id: userId } });
  const activa = usuario?.grupoActivoId
    ? await tx.membresia.findUnique({
        where: { userId_grupoId: { userId, grupoId: usuario.grupoActivoId } },
      })
    : null;
  if (activa) return { grupoId: activa.grupoId, rol: rolSchema.parse(activa.rol) };

  const masAntigua = await tx.membresia.findFirst({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (!masAntigua) return null;

  await tx.usuario.upsert({
    where: { id: userId },
    create: { id: userId, grupoActivoId: masAntigua.grupoId },
    update: { grupoActivoId: masAntigua.grupoId },
  });
  return { grupoId: masAntigua.grupoId, rol: rolSchema.parse(masAntigua.rol) };
}

/**
 * Crea el grupo personal con id deterministico: dos primeras peticiones simultaneas chocan en
 * la clave y la perdedora vuelve a leer lo que dejo la ganadora.
 */
function resolverEnTransaccion(
  userId: string,
  email: string | null,
  nombre: string | null,
): Promise<Resolucion> {
  return db.$transaction(async (tx) => {
    const existente = await grupoExistente(tx, userId);
    if (existente) return existente;

    const grupoId = `g_${userId}`;
    await tx.grupo.create({
      data: {
        id: grupoId,
        nombre: nombreDelGrupo(email, nombre),
        membresias: { create: { userId, rol: "OWNER" } },
      },
    });
    await tx.usuario.upsert({
      where: { id: userId },
      create: { id: userId, grupoActivoId: grupoId },
      update: { grupoActivoId: grupoId },
    });
    return { grupoId, rol: "OWNER" };
  });
}

/** Resuelve (o crea) el grupo activo de la cuenta; la usan requireGrupo y requireGrupoMcp. */
export async function resolverGrupo(
  userId: string,
  email: string | null,
  nombre: string | null,
): Promise<Resolucion> {
  try {
    return await resolverEnTransaccion(userId, email, nombre);
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
      throw error;
    }
    return resolverEnTransaccion(userId, email, nombre);
  }
}

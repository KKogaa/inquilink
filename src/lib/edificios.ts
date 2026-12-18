import { z } from "zod";
import { db } from "./db";
import { whereEdificio, type ContextoGrupo } from "./grupo";

const textoOpcional = z
  .string()
  .trim()
  .default("")
  .transform((value) => value || null);

export const buildingSchema = z.object({
  name: z.string().trim().min(1, "Ingresa el nombre del edificio"),
  address: z.string().trim().min(1, "Ingresa la direccion"),
  district: textoOpcional,
  notes: textoOpcional,
});

export type BuildingInput = z.infer<typeof buildingSchema>;

export type DeleteResult = { deleted: true } | { deleted: false; reason: string };

export function listBuildings(ctx: ContextoGrupo) {
  return db.property.findMany({ where: whereEdificio(ctx), orderBy: { name: "asc" } });
}

/** Una pagina de edificios con sus conteos, y el total del grupo (para la herramienta MCP). */
export async function listarEdificiosPagina(
  ctx: ContextoGrupo,
  { limite, desplazamiento }: { limite: number; desplazamiento: number },
) {
  const where = whereEdificio(ctx);
  const [filas, total] = await Promise.all([
    db.property.findMany({
      where,
      orderBy: { name: "asc" },
      skip: desplazamiento,
      take: limite,
      include: { _count: { select: { units: true, tenants: true } } },
    }),
    db.property.count({ where }),
  ]);
  return { filas, total };
}

export function getBuilding(ctx: ContextoGrupo, id: string) {
  return db.property.findFirst({ where: whereEdificio(ctx, { propertyId: id }) });
}

export async function createBuilding(ctx: ContextoGrupo, data: BuildingInput): Promise<void> {
  await db.property.create({ data: { ...data, grupoId: ctx.grupoId } });
}

export async function updateBuilding(
  ctx: ContextoGrupo,
  id: string,
  data: BuildingInput,
): Promise<boolean> {
  const { count } = await db.property.updateMany({
    where: whereEdificio(ctx, { propertyId: id }),
    data,
  });
  return count > 0;
}

export async function deleteBuilding(ctx: ContextoGrupo, id: string): Promise<DeleteResult> {
  const alcance = whereEdificio(ctx, { propertyId: id });
  const { count } = await db.property.deleteMany({
    where: { AND: [alcance, { units: { none: {} }, tenants: { none: {} } }] },
  });
  if (count > 0) return { deleted: true };

  const building = await db.property.findFirst({
    where: alcance,
    include: { _count: { select: { units: true, tenants: true } } },
  });
  if (!building) return { deleted: false, reason: "El edificio no existe" };

  const leases = await db.lease.count({ where: { unit: { propertyId: building.id } } });
  const { units, tenants } = building._count;
  const reason = `No se puede eliminar: el edificio tiene ${units} unidad(es), ${tenants} inquilino(s) y ${leases} contrato(s).`;
  return { deleted: false, reason };
}

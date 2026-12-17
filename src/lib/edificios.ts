import { z } from "zod";
import { db } from "./db";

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

export function listBuildings() {
  return db.property.findMany({ orderBy: { name: "asc" } });
}

export function getBuilding(id: string) {
  return db.property.findUnique({ where: { id } });
}

export async function createBuilding(data: BuildingInput): Promise<void> {
  await db.property.create({ data });
}

export async function updateBuilding(id: string, data: BuildingInput): Promise<boolean> {
  const { count } = await db.property.updateMany({ where: { id }, data });
  return count > 0;
}

export async function deleteBuilding(id: string): Promise<DeleteResult> {
  const { count } = await db.property.deleteMany({
    where: { id, units: { none: {} }, tenants: { none: {} } },
  });
  if (count > 0) return { deleted: true };

  const building = await db.property.findUnique({
    where: { id },
    include: { _count: { select: { units: true, tenants: true } } },
  });
  if (!building) return { deleted: false, reason: "El edificio no existe" };

  const leases = await db.lease.count({ where: { unit: { propertyId: id } } });
  const { units, tenants } = building._count;
  const reason = `No se puede eliminar: el edificio tiene ${units} unidad(es), ${tenants} inquilino(s) y ${leases} contrato(s).`;
  return { deleted: false, reason };
}

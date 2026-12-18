import { z } from "zod";
import { db } from "./db";
import { whereUnidad, type ContextoGrupo } from "./grupo";

const textoOpcional = z
  .string()
  .trim()
  .default("")
  .transform((value) => value || null);

export const fotoSchema = z.object({
  pathname: z.string().trim().min(1, "Falta la ruta de la foto"),
  contentType: z.string().regex(/^image\//, "El archivo debe ser una imagen"),
  sizeBytes: z.int("El tamano debe ser un numero entero").positive("El tamano debe ser mayor que cero"),
  caption: textoOpcional,
});

export const fotoEdicionSchema = z.object({
  caption: textoOpcional,
  sortOrder: z.int("El orden debe ser un numero entero").min(0, "No puede ser negativo"),
});

export type FotoInput = z.output<typeof fotoSchema>;
export type FotoEdicionInput = z.output<typeof fotoEdicionSchema>;

export type FotoResult = { ok: true; id: string } | { ok: false; error: string };

const UNIDAD_NO_EXISTE: FotoResult = { ok: false, error: "La unidad no existe" };
const FOTO_NO_EXISTE: FotoResult = { ok: false, error: "La foto no existe" };
const ORDEN_AJENA: FotoResult = { ok: false, error: "La reparacion no pertenece a la unidad" };

/** Agrega una foto al final de la unidad; con `ordenId` documenta esa reparacion. */
export async function createPhoto(
  ctx: ContextoGrupo,
  unitId: string,
  data: FotoInput,
  ordenId: string | null = null,
): Promise<FotoResult> {
  const unit = await db.unit.findFirst({ where: { id: unitId, ...whereUnidad(ctx) }, select: { id: true } });
  if (!unit) return UNIDAD_NO_EXISTE;

  if (ordenId) {
    const orden = await db.maintenanceOrder.findFirst({ where: { id: ordenId, unitId: unit.id }, select: { id: true } });
    if (!orden) return ORDEN_AJENA;
  }

  const { _max } = await db.unitPhoto.aggregate({ where: { unitId: unit.id }, _max: { sortOrder: true } });
  const photo = await db.unitPhoto.create({
    data: { unitId: unit.id, maintenanceOrderId: ordenId, sortOrder: (_max.sortOrder ?? -1) + 1, ...data },
    select: { id: true },
  });
  return { ok: true, id: photo.id };
}

export async function updatePhoto(ctx: ContextoGrupo, id: string, data: FotoEdicionInput): Promise<FotoResult> {
  const { count } = await db.unitPhoto.updateMany({ where: { id, unit: whereUnidad(ctx) }, data });
  return count > 0 ? { ok: true, id } : FOTO_NO_EXISTE;
}

/** Fotos de una unidad (y de sus reparaciones) en su orden. */
export function listPhotos(ctx: ContextoGrupo, unitId: string) {
  return db.unitPhoto.findMany({
    where: { unitId, unit: whereUnidad(ctx) },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

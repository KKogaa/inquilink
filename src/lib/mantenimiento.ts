import { z } from "zod";
import { db } from "./db";
import {
  currencySchema,
  repairCategorySchema,
  repairPayerSchema,
  repairPrioritySchema,
  repairStatusSchema,
} from "./domain";
import { whereUnidad, type ContextoGrupo } from "./grupo";
import { tryParseAmountToCents } from "./money";
import { hoyEnLima } from "./sunat-pago";

const textoOpcional = z
  .string()
  .trim()
  .default("")
  .transform((value) => value || null);

const fechaOpcional = z.union([z.literal("").transform(() => null), z.iso.date().transform((v) => new Date(v))]);

const costoOpcional = textoOpcional.transform((value, ctx) => {
  if (value === null) return null;
  const cents = tryParseAmountToCents(value);
  if (cents === null) {
    ctx.addIssue({ code: "custom", message: "El costo debe ser un monto positivo, por ejemplo 120.50" });
    return z.NEVER;
  }
  return cents;
});

export const ordenSchema = z
  .object({
    title: z.string().trim().min(1, "Ingresa un titulo"),
    description: textoOpcional,
    category: repairCategorySchema,
    priority: repairPrioritySchema.default("NORMAL"),
    status: repairStatusSchema.default("REPORTED"),
    reportedAt: z.iso.date("Fecha de reporte invalida").transform((v) => new Date(v)),
    resolvedAt: fechaOpcional.default(null),
    cost: costoOpcional,
    currency: currencySchema.default("PEN"),
    vendor: textoOpcional,
    paidBy: repairPayerSchema.default("OWNER"),
    leaseId: textoOpcional,
  })
  .refine((v) => !v.resolvedAt || v.resolvedAt >= v.reportedAt, {
    path: ["resolvedAt"],
    message: "La fecha de resolucion no puede ser anterior al reporte",
  })
  .transform(({ cost, ...resto }) => ({ ...resto, costCents: cost }));

export type OrdenInput = z.output<typeof ordenSchema>;

export type OrdenResult = { ok: true; id: string } | { ok: false; error: string };

const UNIDAD_NO_EXISTE: OrdenResult = { ok: false, error: "La unidad no existe" };
const ORDEN_NO_EXISTE: OrdenResult = { ok: false, error: "La reparacion no existe" };
const CONTRATO_AJENO: OrdenResult = { ok: false, error: "El contrato no pertenece a la unidad" };

/** Una reparacion resuelta sin fecha de resolucion queda resuelta hoy (Lima). */
function conResolucion(data: OrdenInput, ahora: Date): OrdenInput {
  if (data.status !== "RESOLVED" || data.resolvedAt) return data;
  const hoy = new Date(hoyEnLima(ahora));
  return { ...data, resolvedAt: hoy < data.reportedAt ? data.reportedAt : hoy };
}

async function contratoDeLaUnidad(unitId: string, leaseId: string | null): Promise<boolean> {
  if (!leaseId) return true;
  const lease = await db.lease.findFirst({ where: { id: leaseId, unitId }, select: { id: true } });
  return lease !== null;
}

export async function createOrder(
  ctx: ContextoGrupo,
  unitId: string,
  data: OrdenInput,
  ahora: Date = new Date(),
): Promise<OrdenResult> {
  const unit = await db.unit.findFirst({ where: { id: unitId, ...whereUnidad(ctx) }, select: { id: true } });
  if (!unit) return UNIDAD_NO_EXISTE;
  if (!(await contratoDeLaUnidad(unit.id, data.leaseId))) return CONTRATO_AJENO;

  const order = await db.maintenanceOrder.create({
    data: { unitId: unit.id, ...conResolucion(data, ahora) },
    select: { id: true },
  });
  return { ok: true, id: order.id };
}

export async function updateOrder(
  ctx: ContextoGrupo,
  id: string,
  data: OrdenInput,
  ahora: Date = new Date(),
): Promise<OrdenResult> {
  const alcance = { id, unit: whereUnidad(ctx) };
  const order = await db.maintenanceOrder.findFirst({ where: alcance, select: { unitId: true } });
  if (!order) return ORDEN_NO_EXISTE;
  if (!(await contratoDeLaUnidad(order.unitId, data.leaseId))) return CONTRATO_AJENO;

  const { count } = await db.maintenanceOrder.updateMany({ where: alcance, data: conResolucion(data, ahora) });
  return count > 0 ? { ok: true, id } : ORDEN_NO_EXISTE;
}

/** Reparaciones de una unidad, la mas reciente primero. */
export function listOrders(ctx: ContextoGrupo, unitId: string) {
  return db.maintenanceOrder.findMany({
    where: { unitId, unit: whereUnidad(ctx) },
    orderBy: [{ reportedAt: "desc" }, { createdAt: "desc" }],
  });
}

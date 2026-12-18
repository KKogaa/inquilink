import { z } from "zod";
import { db } from "./db";
import { whereContrato, whereEdificio, type ContextoGrupo, type PropertyScope } from "./grupo";
import { currencySchema, paymentMethodSchema } from "./domain";
import { parseAmountToCents } from "./money";

const amountSchema = z.string().transform((value, ctx) => {
  try {
    return parseAmountToCents(value);
  } catch (error) {
    ctx.addIssue({ code: "custom", message: (error as Error).message });
    return z.NEVER;
  }
});

const optionalAmountSchema = z
  .string()
  .transform((value) => value.trim() || "0")
  .pipe(amountSchema);

export const dateSchema = (message: string) => z.iso.date(message).transform((value) => new Date(value));

export const dueDaySchema = z.coerce
  .number()
  .int("El dia de vencimiento debe ser un numero entero")
  .min(1, "El dia de vencimiento va de 1 a 31")
  .max(31, "El dia de vencimiento va de 1 a 31");

const checkboxSchema = z
  .literal("on")
  .optional()
  .transform((value) => value === "on");

export const newLeaseSchema = z
  .object({
    unitId: z.string("Elige la unidad").min(1, "Elige la unidad"),
    tenantId: z.string("Elige el inquilino").min(1, "Elige el inquilino"),
    startDate: dateSchema("Fecha de inicio invalida"),
    endDate: z.union([z.literal("").transform(() => null), dateSchema("Fecha de fin invalida")]),
    signedAt: dateSchema("Fecha de firma invalida"),
    rent: amountSchema.pipe(z.number().positive("El alquiler debe ser mayor a cero")),
    currency: currencySchema,
    dueDay: dueDaySchema,
    deposit: optionalAmountSchema,
    advance: optionalAmountSchema,
    depositReceived: checkboxSchema,
    advancePaid: checkboxSchema,
    method: paymentMethodSchema,
  })
  .refine((lease) => lease.endDate === null || lease.endDate >= lease.startDate, {
    message: "La fecha de fin no puede ser anterior a la de inicio",
  })
  .transform(({ rent, deposit, advance, ...lease }) => ({
    ...lease,
    rentCents: rent,
    depositCents: deposit,
    advanceCents: advance,
  }));

export async function getLeaseFormOptions(ctx: ContextoGrupo) {
  return db.property.findMany({
    where: whereEdificio(ctx),
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      units: { orderBy: { label: "asc" }, select: { id: true, label: true } },
      tenants: { orderBy: { fullName: "asc" }, select: { id: true, fullName: true } },
    },
  });
}

export const ESTADOS_CONTRATO_MCP = ["ACTIVE", "ENDED", "PENDING"] as const;

/** Una pagina de contratos (mas recientes primero) y el total del filtro, para la herramienta MCP. */
export async function listarContratos(
  ctx: ContextoGrupo,
  {
    scope = {},
    estado,
    limite,
    desplazamiento,
  }: {
    scope?: PropertyScope;
    estado?: (typeof ESTADOS_CONTRATO_MCP)[number];
    limite: number;
    desplazamiento: number;
  },
) {
  const where = { ...whereContrato(ctx, scope), ...(estado ? { status: estado } : {}) };
  const [filas, total] = await Promise.all([
    db.lease.findMany({
      where,
      orderBy: [{ startDate: "desc" }, { id: "asc" }],
      skip: desplazamiento,
      take: limite,
      include: {
        unit: { select: { label: true, property: { select: { id: true, name: true } } } },
        tenant: { select: { id: true, fullName: true } },
      },
    }),
    db.lease.count({ where }),
  ]);
  return { filas, total };
}

export async function getLeaseDetail(ctx: ContextoGrupo, id: string) {
  return db.lease.findFirst({
    where: { id, ...whereContrato(ctx) },
    include: {
      unit: { include: { property: true } },
      tenant: true,
      rentChanges: true,
      charges: {
        orderBy: [{ periodYear: "asc" }, { periodMonth: "asc" }, { type: "asc" }],
        include: { payments: true },
      },
      payments: { orderBy: { paidAt: "asc" } },
      depositMovements: { orderBy: { occurredAt: "asc" } },
    },
  });
}

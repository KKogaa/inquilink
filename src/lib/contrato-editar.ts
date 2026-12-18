import { z } from "zod";
import { dateSchema, dueDaySchema } from "./contratos";
import { db } from "./db";
import { whereContrato, type ContextoGrupo } from "./grupo";
import { leaseDatesOverlap, LeaseOverlapError } from "./domain";

const optionalDateSchema = (message: string) =>
  z.union([z.literal("").transform(() => null), dateSchema(message)]);

export const leaseEditSchema = z.object({
  endDate: optionalDateSchema("Fecha de fin invalida"),
  signedAt: optionalDateSchema("Fecha de firma invalida"),
  dueDay: dueDaySchema,
  noticeDays: z
    .string()
    .trim()
    .min(1, "Ingresa los dias de preaviso")
    .pipe(
      z.coerce
        .number<string>()
        .int("El preaviso debe ser un numero entero de dias")
        .min(0, "El preaviso no puede ser negativo"),
    ),
  notes: z
    .string()
    .trim()
    .transform((value) => value || null),
});

export type LeaseEdit = z.infer<typeof leaseEditSchema>;

export type LeaseEditResult = { ok: true } | { ok: false; error: string };

export async function updateLeaseTerms(
  ctx: ContextoGrupo,
  id: string,
  input: LeaseEdit,
): Promise<LeaseEditResult> {
  return db.$transaction(async (tx) => {
    const lease = await tx.lease.findFirst({ where: { id, ...whereContrato(ctx) } });
    if (!lease) return { ok: false, error: "El contrato no existe" };

    if (input.endDate && input.endDate < lease.startDate) {
      return { ok: false, error: "La fecha de fin no puede ser anterior a la de inicio" };
    }

    const others =
      lease.status === "ACTIVE"
        ? await tx.lease.findMany({
            where: { unitId: lease.unitId, status: "ACTIVE", id: { not: id } },
            include: { tenant: true },
            orderBy: { startDate: "asc" },
          })
        : [];
    const dates = { startDate: lease.startDate, endDate: input.endDate };
    const clash = others.find((other) => leaseDatesOverlap(other, dates));
    if (clash) {
      const error = new LeaseOverlapError({ ...clash, tenantName: clash.tenant.fullName });
      return { ok: false, error: error.message };
    }

    const { count } = await tx.lease.updateMany({
      where: { id, ...whereContrato(ctx) },
      data: input,
    });
    if (count === 0) return { ok: false, error: "El contrato no existe" };
    return { ok: true };
  });
}

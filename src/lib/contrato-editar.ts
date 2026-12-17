import { z } from "zod";
import { dateSchema, dueDaySchema } from "./contratos";
import { db } from "./db";
import { leaseDatesOverlap, LeaseOverlapError } from "./domain";

const optionalDateSchema = (message: string) =>
  z.union([z.literal("").transform(() => null), dateSchema(message)]);

/** Solo los campos corregibles: renta, moneda, unidad e inquilino quedan fuera a proposito. */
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

/** No toca los cargos ya generados: un dia de vencimiento nuevo rige para los que se generen despues. */
export async function updateLeaseTerms(id: string, input: LeaseEdit): Promise<LeaseEditResult> {
  return db.$transaction(async (tx) => {
    const lease = await tx.lease.findUnique({ where: { id } });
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

    await tx.lease.update({ where: { id }, data: input });
    return { ok: true };
  });
}

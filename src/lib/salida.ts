import { z } from "zod";
import { db } from "@/lib/db";
import type { Resultado } from "@/lib/domain";

export const salidaSchema = z.object({
  leaseId: z.string().min(1),
  movedOutAt: z.iso.date(),
  noticeGivenAt: z.union([z.iso.date(), z.literal("")]).optional(),
});

export type SalidaInput = z.output<typeof salidaSchema>;

export type SalidaPreparada = {
  leaseId: string;
  movedOutAt: string;
  noticeGivenAt: Date | null;
  endDate: Date;
};

/** Comprueba que el contrato exista y resuelve preaviso y fin de contrato; no escribe. */
export async function prepararSalida(input: SalidaInput): Promise<Resultado<SalidaPreparada>> {
  const { leaseId, movedOutAt, noticeGivenAt } = input;

  const lease = await db.lease.findUnique({ where: { id: leaseId } });
  if (!lease) return { ok: false, error: "El contrato no existe" };

  return {
    ok: true,
    valor: {
      leaseId,
      movedOutAt,
      noticeGivenAt: noticeGivenAt ? new Date(noticeGivenAt) : lease.noticeGivenAt,
      endDate: lease.endDate ?? new Date(movedOutAt),
    },
  };
}

export async function guardarSalida(salida: SalidaPreparada): Promise<void> {
  await db.lease.update({
    where: { id: salida.leaseId },
    data: {
      movedOutAt: new Date(salida.movedOutAt),
      noticeGivenAt: salida.noticeGivenAt,
      status: "ENDED",
      endDate: salida.endDate,
    },
  });
}

import { z } from "zod";
import { db } from "@/lib/db";
import { whereContrato, type ContextoGrupo } from "@/lib/grupo";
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
export async function prepararSalida(
  ctx: ContextoGrupo,
  input: SalidaInput,
): Promise<Resultado<SalidaPreparada>> {
  const { leaseId, movedOutAt, noticeGivenAt } = input;

  const lease = await db.lease.findFirst({ where: { id: leaseId, ...whereContrato(ctx) } });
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

/** Falso (sin escribir) si el contrato no es del grupo. */
export async function guardarSalida(ctx: ContextoGrupo, salida: SalidaPreparada): Promise<boolean> {
  const { count } = await db.lease.updateMany({
    where: { id: salida.leaseId, ...whereContrato(ctx) },
    data: {
      movedOutAt: new Date(salida.movedOutAt),
      noticeGivenAt: salida.noticeGivenAt,
      status: "ENDED",
      endDate: salida.endDate,
    },
  });
  return count > 0;
}

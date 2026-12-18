import { db } from "./db";
import { wherePago, type ContextoGrupo } from "./grupo";
import { rangoDelAnio, type PagoAnual } from "./resumen-anual";

export async function getPagosDelAnio(ctx: ContextoGrupo, anio: number): Promise<PagoAnual[]> {
  return db.payment.findMany({
    where: { paidAt: rangoDelAnio(anio), ...wherePago(ctx) },
    include: {
      charge: true,
      lease: { include: { tenant: true, unit: { include: { property: true } } } },
    },
    orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
  });
}

import { db } from "./db";
import { rangoDelAnio, type PagoAnual } from "./resumen-anual";

export async function getPagosDelAnio(anio: number): Promise<PagoAnual[]> {
  return db.payment.findMany({
    where: { paidAt: rangoDelAnio(anio) },
    include: {
      charge: true,
      lease: { include: { tenant: true, unit: { include: { property: true } } } },
    },
    orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
  });
}

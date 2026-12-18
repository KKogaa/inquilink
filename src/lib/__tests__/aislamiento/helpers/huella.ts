import type { db as Db } from "@/lib/db";

/** JSON de todo lo alcanzable desde el grupo, ordenado por id: antes === despues significa "intacto". */
export async function huellaDeGrupo(db: typeof Db, grupoId: string): Promise<string> {
  const edificios = await db.property.findMany({
    where: { grupoId },
    orderBy: { id: "asc" },
    include: {
      tenants: { orderBy: { id: "asc" } },
      units: {
        orderBy: { id: "asc" },
        include: {
          photos: { orderBy: { id: "asc" } },
          maintenanceOrders: { orderBy: { id: "asc" } },
          leases: {
            orderBy: { id: "asc" },
            include: {
              charges: { orderBy: { id: "asc" } },
              payments: { orderBy: { id: "asc" } },
              depositMovements: { orderBy: { id: "asc" } },
              rentChanges: { orderBy: { id: "asc" } },
            },
          },
        },
      },
    },
  });
  const sunat = {
    configuracion: await db.ownerSettings.findMany({ where: { grupoId }, orderBy: { id: "asc" } }),
    vencimientos: await db.sunatVencimiento.findMany({ where: { grupoId }, orderBy: { id: "asc" } }),
    pagos: await db.sunatPago.findMany({ where: { grupoId }, orderBy: { id: "asc" } }),
  };
  return JSON.stringify({ edificios, sunat });
}

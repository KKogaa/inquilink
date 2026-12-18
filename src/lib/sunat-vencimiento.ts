import { db } from "./db";
import { fechaCronograma1683 } from "./sunat-cronograma";

const OWNER_ID = "owner";

export async function getRuc(): Promise<string | null> {
  const settings = await db.ownerSettings.findUnique({ where: { id: OWNER_ID } });
  return settings?.ruc ?? null;
}

export async function guardarRuc(ruc: string): Promise<void> {
  await db.ownerSettings.upsert({
    where: { id: OWNER_ID },
    create: { id: OWNER_ID, ruc },
    update: { ruc },
  });
}

export async function fechaVencimiento1683(year: number, month: number): Promise<Date | null> {
  const vencimiento = await db.sunatVencimiento.findUnique({
    where: { year_month: { year, month } },
  });
  if (vencimiento) return vencimiento.dueDate;
  const ruc = await getRuc();
  return ruc ? fechaCronograma1683(ruc, year, month) : null;
}

export async function getVencimientosDelAnio(year: number): Promise<Map<number, Date>> {
  const vencimientos = await db.sunatVencimiento.findMany({ where: { year } });
  return new Map(vencimientos.map(({ month, dueDate }) => [month, dueDate]));
}

export async function reemplazarVencimientos(
  year: number,
  periodos: { month: number; dueDate: Date | null }[],
): Promise<void> {
  await db.$transaction(
    periodos.map(({ month, dueDate }) =>
      dueDate
        ? db.sunatVencimiento.upsert({
            where: { year_month: { year, month } },
            create: { year, month, dueDate },
            update: { dueDate },
          })
        : db.sunatVencimiento.deleteMany({ where: { year, month } }),
    ),
  );
}

import { db } from "./db";
import { filtroGrupo, type ContextoGrupo } from "./grupo";
import { fechaCronograma1683 } from "./sunat-cronograma";

function propiaPrimero<T extends { grupoId: string | null }>(ctx: ContextoGrupo, filas: T[]): T | null {
  return filas.find((fila) => fila.grupoId === ctx.grupoId) ?? filas[0] ?? null;
}

async function configuracionDelGrupo(ctx: ContextoGrupo) {
  const filas = await db.ownerSettings.findMany({ where: filtroGrupo(ctx) });
  return propiaPrimero(ctx, filas);
}

export async function getRuc(ctx: ContextoGrupo): Promise<string | null> {
  const settings = await configuracionDelGrupo(ctx);
  return settings?.ruc ?? null;
}

export async function guardarRuc(ctx: ContextoGrupo, ruc: string): Promise<void> {
  const existente = await configuracionDelGrupo(ctx);
  if (existente) {
    await db.ownerSettings.updateMany({
      where: { id: existente.id, ...filtroGrupo(ctx) },
      data: { ruc },
    });
    return;
  }
  await db.ownerSettings.upsert({
    where: { grupoId: ctx.grupoId },
    create: { id: ctx.grupoId, grupoId: ctx.grupoId, ruc },
    update: { ruc },
  });
}

async function vencimientosDelMes(ctx: ContextoGrupo, year: number, month: number) {
  return db.sunatVencimiento.findMany({ where: { year, month, ...filtroGrupo(ctx) } });
}

export async function fechaVencimiento1683(
  ctx: ContextoGrupo,
  year: number,
  month: number,
): Promise<Date | null> {
  const vencimiento = propiaPrimero(ctx, await vencimientosDelMes(ctx, year, month));
  if (vencimiento) return vencimiento.dueDate;
  const ruc = await getRuc(ctx);
  return ruc ? fechaCronograma1683(ruc, year, month) : null;
}

export async function getVencimientosDelAnio(
  ctx: ContextoGrupo,
  year: number,
): Promise<Map<number, Date>> {
  const vencimientos = await db.sunatVencimiento.findMany({ where: { year, ...filtroGrupo(ctx) } });
  const propios = vencimientos.filter(({ grupoId }) => grupoId === ctx.grupoId);
  const heredados = vencimientos.filter(({ grupoId }) => grupoId !== ctx.grupoId);
  return new Map([...heredados, ...propios].map(({ month, dueDate }) => [month, dueDate]));
}

export async function reemplazarVencimientos(
  ctx: ContextoGrupo,
  year: number,
  periodos: { month: number; dueDate: Date | null }[],
): Promise<void> {
  const existentes = await db.sunatVencimiento.findMany({ where: { year, ...filtroGrupo(ctx) } });
  const operaciones = periodos.map(({ month, dueDate }) => {
    const actual = propiaPrimero(
      ctx,
      existentes.filter((fila) => fila.month === month),
    );
    if (!dueDate) return db.sunatVencimiento.deleteMany({ where: { year, month, ...filtroGrupo(ctx) } });
    if (actual) {
      return db.sunatVencimiento.updateMany({
        where: { id: actual.id, ...filtroGrupo(ctx) },
        data: { dueDate },
      });
    }
    return db.sunatVencimiento.create({ data: { year, month, dueDate, grupoId: ctx.grupoId } });
  });
  await db.$transaction(operaciones);
}

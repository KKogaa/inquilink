import type { ContextoGrupo } from "@/lib/grupo";
import type { db as Db } from "@/lib/db";

export type Mundo = {
  ctx: ContextoGrupo;
  ids: {
    grupo: string;
    edificio: string;
    unidad: string;
    inquilino: string;
    contrato: string;
    cargo: string;
    pago: string;
    garantia: string;
    cambioRenta: string;
    sunatPago: string;
    vencimiento: string;
    orden: string;
    foto: string;
  };
  /** RUC del grupo; los dos terminan en grupos distintos del cronograma. */
  ruc: string;
  /** Texto unico del grupo: aparece en todos sus nombres, asi una fuga se encuentra buscandolo. */
  marca: string;
};

async function sembrar(db: typeof Db, letra: "A" | "B"): Promise<Mundo> {
  const marca = `SECRETO-${letra}`;
  const userId = `user_${letra}`;
  const grupo = await db.grupo.create({
    data: { nombre: `Grupo ${marca}`, membresias: { create: { userId, rol: "OWNER" } } },
  });
  const edificio = await db.property.create({
    data: { name: `Edificio ${marca}`, address: `Calle ${marca} 1`, grupoId: grupo.id },
  });
  const unidad = await db.unit.create({
    data: { propertyId: edificio.id, label: `U-${marca}` },
  });
  const inquilino = await db.tenant.create({
    data: { propertyId: edificio.id, fullName: `Inquilino ${marca}`, docNumber: `DOC-${marca}` },
  });
  const contrato = await db.lease.create({
    data: {
      unitId: unidad.id,
      tenantId: inquilino.id,
      startDate: new Date("2026-01-01"),
      rentCents: 150000,
      notes: marca,
    },
  });
  const cargo = await db.charge.create({
    data: {
      leaseId: contrato.id,
      periodYear: 2026,
      periodMonth: 1,
      dueDate: new Date("2026-01-05"),
      amountCents: 150000,
    },
  });
  const pago = await db.payment.create({
    data: { leaseId: contrato.id, chargeId: cargo.id, paidAt: new Date("2026-01-04"), amountCents: 150000, notes: marca },
  });
  const garantia = await db.depositMovement.create({
    data: { leaseId: contrato.id, occurredAt: new Date("2026-01-01"), amountCents: 150000, reason: marca },
  });
  const cambioRenta = await db.rentChange.create({
    data: { leaseId: contrato.id, effectiveYear: 2026, effectiveMonth: 6, rentCents: 160000 },
  });

  const ruc = letra === "A" ? "20100000001" : "20100000005";
  await db.ownerSettings.create({ data: { id: grupo.id, grupoId: grupo.id, ruc } });
  const sunatPago = await db.sunatPago.create({
    data: {
      grupoId: grupo.id,
      periodYear: 2026,
      periodMonth: letra === "A" ? 1 : 2,
      amountCents: letra === "A" ? 7500 : 7600,
      paidAt: new Date("2026-03-10"),
      numeroOrden: `ORDEN-${marca}`,
    },
  });
  const vencimiento = await db.sunatVencimiento.create({
    data: { grupoId: grupo.id, year: 2026, month: 1, dueDate: new Date(letra === "A" ? "2026-02-24" : "2026-02-25") },
  });
  const orden = await db.maintenanceOrder.create({
    data: { unitId: unidad.id, title: `Reparacion ${marca}`, category: "OTHER", priority: "NORMAL", status: "REPORTED", reportedAt: new Date("2026-02-01") },
  });
  const foto = await db.unitPhoto.create({
    data: { unitId: unidad.id, pathname: `unidades/${marca}.jpg`, contentType: "image/jpeg", sizeBytes: 1000, sortOrder: 0 },
  });

  return {
    marca,
    ruc,
    ctx: { userId, email: `${letra.toLowerCase()}@prueba.pe`, grupoId: grupo.id, rol: "OWNER", legado: false },
    ids: {
      grupo: grupo.id,
      edificio: edificio.id,
      unidad: unidad.id,
      inquilino: inquilino.id,
      contrato: contrato.id,
      cargo: cargo.id,
      pago: pago.id,
      garantia: garantia.id,
      cambioRenta: cambioRenta.id,
      sunatPago: sunatPago.id,
      vencimiento: vencimiento.id,
      orden: orden.id,
      foto: foto.id,
    },
  };
}

/** Dos grupos con un edificio completo cada uno (unidad, inquilino, contrato, cargo, pago, garantia). */
export async function sembrarDosGrupos(db: typeof Db): Promise<{ a: Mundo; b: Mundo }> {
  const a = await sembrar(db, "A");
  const b = await sembrar(db, "B");
  return { a, b };
}

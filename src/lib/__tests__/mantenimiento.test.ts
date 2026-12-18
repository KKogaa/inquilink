import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ContextoGrupo } from "../grupo";
import { crearBaseDePrueba } from "./aislamiento/helpers/base-de-prueba";

let base: Awaited<ReturnType<typeof crearBaseDePrueba>>;
let db: typeof import("../db").db;
let ctx: ContextoGrupo;
let unidadId: string;
let otraUnidadId: string;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  ({ db } = await import("../db"));
  const grupo = await db.grupo.create({ data: { nombre: "Grupo de prueba" } });
  ctx = { userId: "user_prueba", email: null, grupoId: grupo.id, rol: "OWNER", legado: false };
  const edificio = await db.property.create({ data: { grupoId: grupo.id, name: "Edificio", address: "Calle 1" } });
  unidadId = (await db.unit.create({ data: { propertyId: edificio.id, label: "101" } })).id;
  otraUnidadId = (await db.unit.create({ data: { propertyId: edificio.id, label: "102" } })).id;
});

afterAll(async () => {
  await db.$disconnect();
  await base.cerrar();
});

const base_ = { title: "Fuga", category: "PLUMBING", reportedAt: "2026-03-10" };

async function lib() {
  return import("../mantenimiento");
}

describe("ordenSchema", () => {
  it("convierte el costo a centimos y asume PEN, prioridad normal y pago del dueno", async () => {
    const { ordenSchema } = await lib();
    expect(ordenSchema.parse({ ...base_, cost: "120.50" })).toMatchObject({
      costCents: 12050,
      currency: "PEN",
      priority: "NORMAL",
      status: "REPORTED",
      paidBy: "OWNER",
      resolvedAt: null,
    });
    expect(ordenSchema.parse({ ...base_, cost: "10", currency: "USD" })).toMatchObject({ costCents: 1000, currency: "USD" });
    expect(ordenSchema.parse(base_).costCents).toBeNull();
  });

  it("rechaza costo negativo, moneda desconocida y resolucion anterior al reporte", async () => {
    const { ordenSchema } = await lib();
    expect(ordenSchema.safeParse({ ...base_, cost: "-5" }).success).toBe(false);
    expect(ordenSchema.safeParse({ ...base_, cost: "abc" }).success).toBe(false);
    expect(ordenSchema.safeParse({ ...base_, currency: "EUR" }).success).toBe(false);
    expect(ordenSchema.safeParse({ ...base_, resolvedAt: "2026-03-09" }).success).toBe(false);
    expect(ordenSchema.safeParse({ ...base_, resolvedAt: "2026-03-10" }).success).toBe(true);
  });
});

describe("reparaciones", () => {
  it("una reparacion RESOLVED sin fecha queda resuelta hoy en Lima", async () => {
    const { ordenSchema, createOrder, updateOrder } = await lib();
    // 2026-04-02 02:00 UTC es todavia 2026-04-01 en Lima (UTC-5).
    const ahora = new Date("2026-04-02T02:00:00Z");
    const creada = await createOrder(ctx, unidadId, ordenSchema.parse({ ...base_, status: "RESOLVED" }), ahora);
    if (!creada.ok) throw new Error(creada.error);
    expect((await db.maintenanceOrder.findUnique({ where: { id: creada.id } }))?.resolvedAt?.toISOString()).toBe(
      "2026-04-01T00:00:00.000Z",
    );

    const pendiente = await createOrder(ctx, unidadId, ordenSchema.parse(base_), ahora);
    if (!pendiente.ok) throw new Error(pendiente.error);
    await updateOrder(ctx, pendiente.id, ordenSchema.parse({ ...base_, status: "RESOLVED" }), ahora);
    expect((await db.maintenanceOrder.findUnique({ where: { id: pendiente.id } }))?.resolvedAt?.toISOString()).toBe(
      "2026-04-01T00:00:00.000Z",
    );
  });

  it("guarda el costo en centimos con su moneda", async () => {
    const { ordenSchema, createOrder } = await lib();
    const r = await createOrder(ctx, unidadId, ordenSchema.parse({ ...base_, cost: "120.50", currency: "USD" }));
    if (!r.ok) throw new Error(r.error);
    expect(await db.maintenanceOrder.findUnique({ where: { id: r.id } })).toMatchObject({ costCents: 12050, currency: "USD" });
  });

  it("lista las de la unidad, la mas reciente primero, y ninguna de otra unidad", async () => {
    const { ordenSchema, createOrder, listOrders } = await lib();
    const nueva = (fecha: string, title: string, unit = otraUnidadId) =>
      createOrder(ctx, unit, ordenSchema.parse({ ...base_, title, reportedAt: fecha }));
    await nueva("2026-01-01", "vieja");
    await nueva("2026-06-01", "nueva");
    await nueva("2026-03-01", "media");
    await nueva("2026-02-01", "ajena", unidadId);

    expect((await listOrders(ctx, otraUnidadId)).map((o) => o.title)).toEqual(["nueva", "media", "vieja"]);
    expect((await listOrders(ctx, unidadId)).map((o) => o.title)).not.toContain("nueva");
  });

  it("rechaza un contrato que no es de la unidad", async () => {
    const { ordenSchema, createOrder } = await lib();
    const r = await createOrder(ctx, unidadId, ordenSchema.parse({ ...base_, leaseId: "no-es-de-la-unidad" }));
    expect(r).toEqual({ ok: false, error: "El contrato no pertenece a la unidad" });
  });
});

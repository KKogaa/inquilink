import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ContextoGrupo } from "../grupo";
import { crearBaseDePrueba } from "./aislamiento/helpers/base-de-prueba";

let base: Awaited<ReturnType<typeof crearBaseDePrueba>>;
let unidades: typeof import("../unidades");
let db: typeof import("../db").db;
let ctx: ContextoGrupo;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  unidades = await import("../unidades");
  ({ db } = await import("../db"));
  const grupo = await db.grupo.create({ data: { nombre: "Grupo de prueba" } });
  ctx = { userId: "user_prueba", email: null, grupoId: grupo.id, rol: "OWNER", legado: false };
});

afterAll(async () => {
  await db.$disconnect();
  await base.cerrar();
});

const vacios = { label: "101", floor: "", bedrooms: "", area: "", notes: "" };

function datos(cambios: Partial<typeof vacios> = {}) {
  return unidades.unitSchema.parse({ ...vacios, ...cambios });
}

async function nuevoEdificio() {
  return db.property.create({ data: { grupoId: ctx.grupoId, name: "Edificio Prueba", address: "Calle Falsa 123" } });
}

describe("unitSchema", () => {
  it("guarda null en los opcionales vacios y convierte los numeros", () => {
    expect(datos()).toEqual({
      label: "101",
      floor: null,
      bedrooms: null,
      area: null,
      notes: null,
    });
    expect(datos({ floor: "-1", bedrooms: "0", area: " 68.5 " })).toMatchObject({
      floor: -1,
      bedrooms: 0,
      area: 68.5,
    });
  });

  it("rechaza etiqueta en blanco y numeros invalidos", () => {
    const result = unidades.unitSchema.safeParse({
      ...vacios,
      label: "  ",
      floor: "1.5",
      bedrooms: "-1",
      area: "abc",
    });

    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([
      "label",
      "floor",
      "bedrooms",
      "area",
    ]);
  });
});

describe("unidades", () => {
  it("agrega unidades a la lista de su edificio", async () => {
    const building = await nuevoEdificio();
    const other = await nuevoEdificio();

    expect(await unidades.createUnit(ctx, building.id, datos())).toEqual({ ok: true });
    expect(await unidades.createUnit(ctx, other.id, datos())).toEqual({ ok: true });

    expect((await unidades.listUnits(ctx, building.id)).map((unit) => unit.label)).toEqual(["101"]);
  });

  it("rechaza una etiqueta repetida en el mismo edificio sin guardar nada", async () => {
    const building = await nuevoEdificio();
    await unidades.createUnit(ctx, building.id, datos());
    await unidades.createUnit(ctx, building.id, datos({ label: "102" }));
    const [, second] = await unidades.listUnits(ctx, building.id);

    expect(await unidades.createUnit(ctx, building.id, datos())).toMatchObject({ field: "label" });
    expect(await unidades.updateUnit(ctx, second.id, datos({ floor: "9" }))).toMatchObject({
      field: "label",
    });
    expect(await unidades.listUnits(ctx, building.id)).toMatchObject([
      { label: "101" },
      { label: "102", floor: null },
    ]);
  });

  it("guarda los cambios de una unidad sin contratos", async () => {
    const building = await nuevoEdificio();
    await unidades.createUnit(ctx, building.id, datos());
    const [unit] = await unidades.listUnits(ctx, building.id);
    const cambios = { floor: "2", bedrooms: "3", area: "80", notes: "Con balcon" };

    expect(await unidades.updateUnit(ctx, unit.id, datos(cambios))).toEqual({ ok: true });
    expect(await unidades.listUnits(ctx, building.id)).toMatchObject([
      { floor: 2, bedrooms: 3, area: 80, notes: "Con balcon" },
    ]);
  });

  it("no elimina una unidad con un contrato, aunque este terminado", async () => {
    const building = await nuevoEdificio();
    await unidades.createUnit(ctx, building.id, datos());
    const [unit] = await unidades.listUnits(ctx, building.id);
    const tenant = await db.tenant.create({
      data: { propertyId: building.id, fullName: "Inquilino Prueba", docNumber: "00000000" },
    });
    await db.lease.create({
      data: {
        unitId: unit.id,
        tenantId: tenant.id,
        startDate: new Date("2025-01-01"),
        rentCents: 100000,
        dueDay: 5,
        status: "ENDED",
      },
    });

    expect(await unidades.deleteUnit(ctx, unit.id)).toEqual({
      ok: false,
      error: "No se puede eliminar: la unidad tiene contratos",
    });
    expect(await unidades.listUnits(ctx, building.id)).toHaveLength(1);
  });

  it.each([
    ["fotos", (unitId: string) => db.unitPhoto.create({ data: { unitId, pathname: "a.jpg", contentType: "image/jpeg", sizeBytes: 1, sortOrder: 0 } })],
    ["reparaciones", (unitId: string) => db.maintenanceOrder.create({ data: { unitId, title: "x", category: "OTHER", priority: "LOW", status: "REPORTED", reportedAt: new Date() } })],
  ])("no elimina una unidad con %s", async (_nombre, crear) => {
    const building = await nuevoEdificio();
    await unidades.createUnit(ctx, building.id, datos());
    const [unit] = await unidades.listUnits(ctx, building.id);
    await crear(unit.id);

    expect(await unidades.deleteUnit(ctx, unit.id)).toEqual({
      ok: false,
      error: "Borra antes sus fotos y reparaciones",
    });
    expect(await unidades.listUnits(ctx, building.id)).toHaveLength(1);
  });

  it("elimina una unidad sin contratos", async () => {
    const building = await nuevoEdificio();
    await unidades.createUnit(ctx, building.id, datos());
    const [unit] = await unidades.listUnits(ctx, building.id);

    expect(await unidades.deleteUnit(ctx, unit.id)).toEqual({ ok: true });
    expect(await unidades.listUnits(ctx, building.id)).toEqual([]);
  });

  it("informa cuando la unidad o el edificio no existen", async () => {
    expect(await unidades.createUnit(ctx, "no-existe", datos())).toMatchObject({ ok: false });
    expect(await unidades.updateUnit(ctx, "no-existe", datos())).toMatchObject({ ok: false });
    expect(await unidades.deleteUnit(ctx, "no-existe")).toMatchObject({ ok: false });
  });

  describe("getUnitDetail", () => {
    async function unidadConContratos() {
      const building = await nuevoEdificio();
      await unidades.createUnit(ctx, building.id, datos());
      const [unit] = await unidades.listUnits(ctx, building.id);
      const tenant = await db.tenant.create({
        data: { propertyId: building.id, fullName: "Inquilino Prueba", docNumber: "00000000" },
      });
      const lease = (startDate: string, status: string) =>
        db.lease.create({
          data: { unitId: unit.id, tenantId: tenant.id, startDate: new Date(startDate), rentCents: 100000, status },
        });
      return { building, unit, antiguo: await lease("2024-01-01", "ENDED"), vigente: await lease("2025-06-01", "ACTIVE") };
    }

    it("lista los contratos del mas reciente al mas antiguo y solo 6 pagos, los ultimos", async () => {
      const { building, unit, antiguo, vigente } = await unidadConContratos();
      for (let day = 1; day <= 8; day++) {
        await db.payment.create({
          data: {
            leaseId: day % 2 ? antiguo.id : vigente.id,
            amountCents: day * 100,
            currency: day % 2 ? "USD" : "PEN",
            paidAt: new Date(`2025-07-${String(day).padStart(2, "0")}`),
            method: "CASH",
          },
        });
      }

      const detail = await unidades.getUnitDetail(ctx, building.id, unit.id);

      expect(detail?.unit.leases.map((lease) => lease.id)).toEqual([vigente.id, antiguo.id]);
      expect(detail?.recentPayments.map((payment) => payment.amountCents)).toEqual([
        800, 700, 600, 500, 400, 300,
      ]);
    });

    it("devuelve null si la unidad es de otro edificio o no existe", async () => {
      const { unit } = await unidadConContratos();
      const otro = await nuevoEdificio();

      expect(await unidades.getUnitDetail(ctx, otro.id, unit.id)).toBeNull();
      expect(await unidades.getUnitDetail(ctx, otro.id, "no-existe")).toBeNull();
    });
  });
});

describe("listUnitsWithOccupancy", () => {
  const fecha = (iso: string) => new Date(`${iso}T00:00:00Z`);

  async function contrato(propertyId: string, unitId: string, datos: Record<string, unknown>) {
    const tenant = await db.tenant.create({ data: { propertyId, fullName: "Rosa Quispe" } });
    return db.lease.create({
      data: { unitId, tenantId: tenant.id, startDate: fecha("2025-01-01"), rentCents: 180000, ...datos },
    });
  }

  it("distingue ocupada, vacante con historial y vacante sin historial, en orden natural", async () => {
    const edificio = await nuevoEdificio();
    const [u2, u10, u101, u404] = await Promise.all(
      ["2", "10", "101", "404"].map((label) =>
        db.unit.create({ data: { propertyId: edificio.id, label } }),
      ),
    );
    await contrato(edificio.id, u101.id, { status: "ACTIVE", dueDay: 5, currency: "USD", rentCents: 50000 });
    await contrato(edificio.id, u404.id, { status: "ENDED", endDate: fecha("2026-08-31") });

    const unidades = await unidades_(edificio.id);
    expect(unidades.map((unit) => unit.label)).toEqual(["2", "10", "101", "404"]);
    expect(unidades.map((unit) => unit.id)).toEqual([u2.id, u10.id, u101.id, u404.id]);
    expect(unidades[0].ocupacion).toEqual({ estado: "VACANTE", desde: null, ultimaRentaCents: null, currency: null });
    expect(unidades[2].ocupacion).toEqual({
      estado: "OCUPADA",
      tenantName: "Rosa Quispe",
      rentCents: 50000,
      currency: "USD",
      dueDay: 5,
    });
    expect(unidades[3].ocupacion).toEqual({
      estado: "VACANTE",
      desde: { year: 2026, month: 8 },
      ultimaRentaCents: 180000,
      currency: "PEN",
    });
  });

  it("usa la fecha de salida real y el ultimo contrato cuando hay varios", async () => {
    const edificio = await nuevoEdificio();
    const unit = await db.unit.create({ data: { propertyId: edificio.id, label: "1" } });
    await contrato(edificio.id, unit.id, { status: "ENDED", endDate: fecha("2025-12-31"), rentCents: 100000 });
    await contrato(edificio.id, unit.id, {
      status: "ENDED",
      endDate: fecha("2026-06-30"),
      movedOutAt: fecha("2026-05-20"),
      rentCents: 150000,
    });

    const [fila] = await unidades_(edificio.id);
    expect(fila.ocupacion).toMatchObject({ desde: { year: 2026, month: 5 }, ultimaRentaCents: 150000 });
  });

  it("ignora contratos PENDING y usa la renta vigente por cambios de renta", async () => {
    const edificio = await nuevoEdificio();
    const unit = await db.unit.create({ data: { propertyId: edificio.id, label: "1" } });
    await contrato(edificio.id, unit.id, { status: "PENDING", endDate: fecha("2030-01-01") });
    const activo = await contrato(edificio.id, unit.id, { status: "ACTIVE", rentCents: 100000 });
    await db.rentChange.create({
      data: { leaseId: activo.id, effectiveYear: 2020, effectiveMonth: 1, rentCents: 120000 },
    });

    const [fila] = await unidades_(edificio.id);
    expect(fila.ocupacion).toMatchObject({ estado: "OCUPADA", rentCents: 120000 });
  });

  it("no mezcla unidades de otros edificios", async () => {
    const [a, b] = [await nuevoEdificio(), await nuevoEdificio()];
    await db.unit.create({ data: { propertyId: a.id, label: "A" } });
    await db.unit.create({ data: { propertyId: b.id, label: "B" } });
    expect((await unidades_(a.id)).map((unit) => unit.label)).toEqual(["A"]);
  });

  it("devuelve lista vacia si el edificio no tiene unidades", async () => {
    expect(await unidades_((await nuevoEdificio()).id)).toEqual([]);
  });

  function unidades_(propertyId: string) {
    return unidades.listUnitsWithOccupancy(ctx, { propertyId });
  }
});

describe("alta masiva de unidades", () => {
  const bulk = (cambios = {}) =>
    unidades.bulkUnitsSchema.parse({ desde: "1", hasta: "4", porPiso: "3", ...cambios });

  it("genera piso*100+n con su piso", () => {
    const filas = unidades.bulkUnitLabels(bulk());
    expect(filas).toHaveLength(12);
    expect(filas[0]).toEqual({ label: "101", floor: 1 });
    expect(filas[11]).toEqual({ label: "403", floor: 4 });
  });

  it("rechaza rangos invertidos y mas de 200 unidades", () => {
    expect(unidades.bulkUnitsSchema.safeParse({ desde: "5", hasta: "2", porPiso: "3" }).success).toBe(false);
    expect(unidades.bulkUnitsSchema.safeParse({ desde: "1", hasta: "30", porPiso: "7" }).success).toBe(false);
    expect(unidades.bulkUnitsSchema.safeParse({ desde: "1", hasta: "2", porPiso: "x" }).success).toBe(false);
  });

  it("marca las existentes en la vista previa y crea solo el resto", async () => {
    const edificio = await nuevoEdificio();
    await db.unit.create({ data: { propertyId: edificio.id, label: "201", floor: 2 } });

    const vista = await unidades.previewUnitsBulk(ctx, edificio.id, bulk());
    expect(vista?.filter((fila) => fila.exists).map((fila) => fila.label)).toEqual(["201"]);

    const result = await unidades.createUnitsBulk(ctx, edificio.id, bulk());
    expect(result).toEqual({ ok: true, created: 11, skipped: 1 });
    expect(await db.unit.count({ where: { propertyId: edificio.id } })).toBe(12);
    expect((await db.unit.findFirst({ where: { propertyId: edificio.id, label: "403" } }))?.floor).toBe(4);
  });

  it("no crea ninguna si el edificio no existe", async () => {
    const result = await unidades.createUnitsBulk(ctx, "no-existe", bulk());
    expect(result.ok).toBe(false);
    expect(await db.unit.count({ where: { propertyId: "no-existe" } })).toBe(0);
  });
});

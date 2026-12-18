import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "inquilink-"));
const url = `file:${join(dir, "test.db")}`;

let unidades: typeof import("../unidades");
let db: typeof import("../db").db;

beforeAll(async () => {
  const client = createClient({ url });
  const migrations = "prisma/migrations";
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  await client.executeMultiple(
    names.map((name) => readFileSync(join(migrations, name, "migration.sql"), "utf8")).join("\n"),
  );
  client.close();

  process.env.DATABASE_URL = url;
  unidades = await import("../unidades");
  ({ db } = await import("../db"));
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

const vacios = { label: "101", floor: "", bedrooms: "", area: "", notes: "" };

function datos(cambios: Partial<typeof vacios> = {}) {
  return unidades.unitSchema.parse({ ...vacios, ...cambios });
}

async function nuevoEdificio() {
  return db.property.create({ data: { name: "Edificio Prueba", address: "Calle Falsa 123" } });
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

    expect(await unidades.createUnit(building.id, datos())).toEqual({ ok: true });
    expect(await unidades.createUnit(other.id, datos())).toEqual({ ok: true });

    expect((await unidades.listUnits(building.id)).map((unit) => unit.label)).toEqual(["101"]);
  });

  it("rechaza una etiqueta repetida en el mismo edificio sin guardar nada", async () => {
    const building = await nuevoEdificio();
    await unidades.createUnit(building.id, datos());
    await unidades.createUnit(building.id, datos({ label: "102" }));
    const [, second] = await unidades.listUnits(building.id);

    expect(await unidades.createUnit(building.id, datos())).toMatchObject({ field: "label" });
    expect(await unidades.updateUnit(second.id, datos({ floor: "9" }))).toMatchObject({
      field: "label",
    });
    expect(await unidades.listUnits(building.id)).toMatchObject([
      { label: "101" },
      { label: "102", floor: null },
    ]);
  });

  it("guarda los cambios de una unidad sin contratos", async () => {
    const building = await nuevoEdificio();
    await unidades.createUnit(building.id, datos());
    const [unit] = await unidades.listUnits(building.id);
    const cambios = { floor: "2", bedrooms: "3", area: "80", notes: "Con balcon" };

    expect(await unidades.updateUnit(unit.id, datos(cambios))).toEqual({ ok: true });
    expect(await unidades.listUnits(building.id)).toMatchObject([
      { floor: 2, bedrooms: 3, area: 80, notes: "Con balcon" },
    ]);
  });

  it("no elimina una unidad con un contrato, aunque este terminado", async () => {
    const building = await nuevoEdificio();
    await unidades.createUnit(building.id, datos());
    const [unit] = await unidades.listUnits(building.id);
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

    expect(await unidades.deleteUnit(unit.id)).toEqual({
      ok: false,
      error: "No se puede eliminar: la unidad tiene contratos",
    });
    expect(await unidades.listUnits(building.id)).toHaveLength(1);
  });

  it("elimina una unidad sin contratos", async () => {
    const building = await nuevoEdificio();
    await unidades.createUnit(building.id, datos());
    const [unit] = await unidades.listUnits(building.id);

    expect(await unidades.deleteUnit(unit.id)).toEqual({ ok: true });
    expect(await unidades.listUnits(building.id)).toEqual([]);
  });

  it("informa cuando la unidad o el edificio no existen", async () => {
    expect(await unidades.createUnit("no-existe", datos())).toMatchObject({ ok: false });
    expect(await unidades.updateUnit("no-existe", datos())).toMatchObject({ ok: false });
    expect(await unidades.deleteUnit("no-existe")).toMatchObject({ ok: false });
  });

  describe("getUnitDetail", () => {
    async function unidadConContratos() {
      const building = await nuevoEdificio();
      await unidades.createUnit(building.id, datos());
      const [unit] = await unidades.listUnits(building.id);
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

      const detail = await unidades.getUnitDetail(building.id, unit.id);

      expect(detail?.unit.leases.map((lease) => lease.id)).toEqual([vigente.id, antiguo.id]);
      expect(detail?.recentPayments.map((payment) => payment.amountCents)).toEqual([
        800, 700, 600, 500, 400, 300,
      ]);
    });

    it("devuelve null si la unidad es de otro edificio o no existe", async () => {
      const { unit } = await unidadConContratos();
      const otro = await nuevoEdificio();

      expect(await unidades.getUnitDetail(otro.id, unit.id)).toBeNull();
      expect(await unidades.getUnitDetail(otro.id, "no-existe")).toBeNull();
    });
  });
});

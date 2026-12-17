import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "inquilink-"));
const url = `file:${join(dir, "test.db")}`;

let edificios: typeof import("../edificios");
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
  edificios = await import("../edificios");
  ({ db } = await import("../db"));
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

const datos = { name: "Edificio Prueba", address: "Calle Falsa 123", district: "", notes: "" };

async function nuevoEdificio() {
  return db.property.create({ data: { name: "Edificio Prueba", address: "Calle Falsa 123" } });
}

describe("buildingSchema", () => {
  it("rechaza nombre y direccion vacios o en blanco", () => {
    const result = edificios.buildingSchema.safeParse({ ...datos, name: "", address: "   " });

    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["name", "address"]);
  });

  it("recorta espacios y guarda null en los opcionales vacios", () => {
    const result = edificios.buildingSchema.parse({ ...datos, name: "  Torre  " });

    expect(result).toEqual({
      name: "Torre",
      address: "Calle Falsa 123",
      district: null,
      notes: null,
    });
  });
});

describe("edificios", () => {
  it("crea y edita un edificio", async () => {
    await edificios.createBuilding(edificios.buildingSchema.parse({ ...datos, name: "Torre Alta" }));
    const [created] = await edificios.listBuildings();

    const saved = await edificios.updateBuilding(
      created.id,
      edificios.buildingSchema.parse({ ...datos, district: "Lince", notes: "Portero" }),
    );

    expect(saved).toBe(true);
    expect(await edificios.getBuilding(created.id)).toMatchObject({
      name: "Edificio Prueba",
      district: "Lince",
      notes: "Portero",
    });
  });

  it("informa cuando se edita un edificio que no existe", async () => {
    expect(await edificios.updateBuilding("no-existe", edificios.buildingSchema.parse(datos))).toBe(
      false,
    );
  });

  it("borra un edificio vacio", async () => {
    const { id } = await nuevoEdificio();

    expect(await edificios.deleteBuilding(id)).toEqual({ deleted: true });
    expect(await edificios.getBuilding(id)).toBeNull();
  });

  it.each([
    ["unidades", { units: { create: { label: "101" } } }, "1 unidad(es), 0 inquilino(s)"],
    ["inquilinos", { tenants: { create: { fullName: "Persona" } } }, "0 unidad(es), 1 inquilino(s)"],
  ])("no borra un edificio con %s", async (_caso, hijos, motivo) => {
    const { id } = await db.property.create({
      data: { name: "Ocupado", address: "Av. Prueba 1", ...hijos },
    });

    expect(await edificios.deleteBuilding(id)).toMatchObject({
      deleted: false,
      reason: expect.stringContaining(motivo),
    });
    expect(await edificios.getBuilding(id)).not.toBeNull();
  });

  it("no borra un edificio con contratos ni sus datos", async () => {
    const { id } = await db.property.create({
      data: {
        name: "Alquilado",
        address: "Av. Prueba 2",
        units: { create: { label: "201" } },
        tenants: { create: { fullName: "Persona" } },
      },
      include: { units: true, tenants: true },
    });
    const unit = await db.unit.findFirstOrThrow({ where: { propertyId: id } });
    const tenant = await db.tenant.findFirstOrThrow({ where: { propertyId: id } });
    await db.lease.create({
      data: { unitId: unit.id, tenantId: tenant.id, startDate: new Date(), rentCents: 100000 },
    });

    expect(await edificios.deleteBuilding(id)).toMatchObject({
      deleted: false,
      reason: expect.stringContaining("1 contrato(s)"),
    });
    expect(await db.lease.count({ where: { unitId: unit.id } })).toBe(1);
  });
});

import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../db";
import { startLease } from "../queries";
import { rentaRecibidaPorMes } from "../tax";

const carpeta = vi.hoisted(() => ({ dir: "" }));

// Base SQLite temporal con las migraciones reales; nunca toca dev.db ni Turso.
vi.mock("../db", async () => {
  const { PrismaLibSql } = await import("@prisma/adapter-libsql");
  const { PrismaClient } = await import("../../generated/prisma/client");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  carpeta.dir = mkdtempSync(join(tmpdir(), "inquilink-tax-"));
  const url = `file:${join(carpeta.dir, "test.db")}`;
  return { db: new PrismaClient({ adapter: new PrismaLibSql({ url }) }) };
});

let norte: { id: string };
let sur: { id: string };

async function crearContrato(nombre: string, currency: "PEN" | "USD", rentCents: number) {
  const edificio = await db.property.create({ data: { name: nombre, address: "Av. Prueba 1" } });
  const unit = await db.unit.create({ data: { propertyId: edificio.id, label: "101" } });
  const tenant = await db.tenant.create({
    data: { propertyId: edificio.id, fullName: `Inquilino ${nombre}` },
  });
  const lease = await startLease({
    unitId: unit.id,
    tenantId: tenant.id,
    startDate: new Date("2026-10-01"),
    signedAt: new Date("2026-09-30"),
    rentCents,
    currency,
    dueDay: 5,
    depositCents: rentCents,
    advanceCents: rentCents,
    depositReceived: true,
    advancePaid: true,
  });
  return { edificio, lease };
}

function pagar(leaseId: string, paidAt: string, amountCents: number, chargeId?: string) {
  return db.payment.create({
    data: { leaseId, chargeId, paidAt: new Date(paidAt), amountCents, currency: "PEN" },
  });
}

beforeAll(async () => {
  const sql = createClient({ url: `file:${join(carpeta.dir, "test.db")}` });
  const migraciones = join(process.cwd(), "prisma/migrations");
  for (const nombre of readdirSync(migraciones).sort()) {
    const ruta = join(migraciones, nombre);
    if (statSync(ruta).isDirectory()) {
      await sql.executeMultiple(readFileSync(join(ruta, "migration.sql"), "utf8"));
    }
  }
  sql.close();

  const pen = await crearContrato("Norte", "PEN", 123_450);
  norte = pen.edificio;
  sur = (await crearContrato("Sur", "USD", 50_000)).edificio;

  const mantenimiento = await db.charge.create({
    data: {
      leaseId: pen.lease.id,
      type: "MAINTENANCE",
      periodYear: 2026,
      periodMonth: 10,
      dueDate: new Date("2026-10-05"),
      amountCents: 8_000,
    },
  });
  // El cargo es de octubre pero se cobra en noviembre: manda la fecha de pago.
  await pagar(pen.lease.id, "2026-11-01", 100_000);
  await pagar(pen.lease.id, "2026-10-31", 8_000, mantenimiento.id);
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(carpeta.dir, { recursive: true, force: true });
});

describe("rentaRecibidaPorMes", () => {
  it("incluye el mes adelantado y excluye la garantia, con USD aparte", async () => {
    const [pen, usd] = await rentaRecibidaPorMes(2026, 9);

    expect(pen).toMatchObject({ currency: "PEN", baseCents: 123_450, estimadoCents: 6_200 });
    expect(usd).toMatchObject({ currency: "USD", baseCents: 50_000, estimadoCents: 2_500 });
    expect(pen.porEdificio).toMatchObject([
      { propertyName: "Norte", estimadoCents: 6_173, porUnidad: [{ unitLabel: "101" }] },
    ]);
  });

  it("usa la fecha de pago y separa los cobros que no son alquiler", async () => {
    const [octubre] = await rentaRecibidaPorMes(2026, 10);
    const [noviembre] = await rentaRecibidaPorMes(2026, 11);

    expect(octubre).toMatchObject({ baseCents: 0, otrosCobrosCents: 8_000, estimadoCents: 0 });
    expect(noviembre).toMatchObject({ baseCents: 100_000, estimadoCents: 5_000 });
  });

  it("filtra por edificio", async () => {
    const monedas = await rentaRecibidaPorMes(2026, 9, { propertyId: sur.id });
    const [soloNorte] = await rentaRecibidaPorMes(2026, 9, { propertyId: norte.id });

    expect(monedas.map((moneda) => moneda.baseCents)).toEqual([0, 50_000]);
    expect(soloNorte.porEdificio).toHaveLength(1);
  });

  it("un mes sin cobros da cero en soles", async () => {
    expect(await rentaRecibidaPorMes(2025, 1)).toEqual([
      { currency: "PEN", baseCents: 0, otrosCobrosCents: 0, estimadoCents: 0, porEdificio: [] },
    ]);
  });
});

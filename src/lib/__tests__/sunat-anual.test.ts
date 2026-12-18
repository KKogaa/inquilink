import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../db";
import type { ContextoGrupo } from "../grupo";
import { startLease } from "../queries";
import { armarResumenSunat, type MesSunat } from "../sunat-anual";
import { getResumenSunatAnual } from "../sunat-anual-queries";

const carpeta = vi.hoisted(() => ({ dir: "" }));

vi.mock("../db", async () => {
  const { PrismaLibSql } = await import("@prisma/adapter-libsql");
  const { PrismaClient } = await import("../../generated/prisma/client");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  carpeta.dir = mkdtempSync(join(tmpdir(), "inquilink-sunat-anual-"));
  const url = `file:${join(carpeta.dir, "test.db")}`;
  return { db: new PrismaClient({ adapter: new PrismaLibSql({ url }) }) };
});

let ctx: ContextoGrupo;
let norte: { id: string };

async function crearContrato(nombre: string, currency: "PEN" | "USD", rentCents: number) {
  const edificio = await db.property.create({
    data: { name: nombre, address: "Av. Prueba 1", grupoId: ctx.grupoId },
  });
  const unit = await db.unit.create({ data: { propertyId: edificio.id, label: "101" } });
  const tenant = await db.tenant.create({
    data: { propertyId: edificio.id, fullName: `Inquilino ${nombre}` },
  });
  const lease = await startLease(ctx, {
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
  const grupo = await db.grupo.create({ data: { nombre: "Grupo de prueba" } });
  ctx = { userId: "user_prueba", email: null, grupoId: grupo.id, rol: "OWNER", legado: false };

  norte = (await crearContrato("Norte", "PEN", 123_450)).edificio;
  await crearContrato("Sur", "USD", 50_000);
  await db.sunatPago.create({
    data: {
      periodYear: 2026,
      periodMonth: 9,
      currency: "PEN",
      amountCents: 5_000,
      paidAt: new Date("2026-10-10"),
      numeroOrden: "000001",
      grupoId: ctx.grupoId,
    },
  });
  await db.sunatVencimiento.create({
    data: { year: 2026, month: 10, dueDate: new Date("2026-11-12"), grupoId: ctx.grupoId },
  });
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(carpeta.dir, { recursive: true, force: true });
});

const HOY = new Date("2026-12-17T12:00:00Z");

describe("armarResumenSunat: estado por moneda", () => {
  function estados(mes: Partial<MesSunat>, sinPago: "vencido" | "pendiente" | "sin fecha") {
    const monedas = armarResumenSunat([
      { month: 1, rentas: [], sunat: { sinPago, pagos: [] }, ...mes },
      { month: 2, rentas: [{ currency: "USD", baseCents: 100_00, estimadoCents: 5_00 }], sunat: null },
    ]);
    return Object.fromEntries(monedas.map(({ currency, filas }) => [currency, filas[0].estado]));
  }

  it.each(["vencido", "pendiente", "sin fecha"] as const)(
    "sin alquiler ni pago no hay nada que pagar, aunque el mes este %s",
    (sinPago) => {
      expect(estados({}, sinPago)).toEqual({ PEN: "sin deuda", USD: "sin deuda" });
    },
  );

  it("un pago en soles no marca como pagada la moneda sin deuda", () => {
    const sunat: MesSunat["sunat"] = {
      sinPago: "vencido",
      pagos: [{ currency: "PEN", amountCents: 50_00 }],
    };

    expect(estados({ sunat }, "vencido")).toEqual({ PEN: "pagado", USD: "sin deuda" });
  });

  it.each(["vencido", "pendiente"] as const)(
    "con estimado y sin pago en su moneda queda %s",
    (sinPago) => {
      const rentas: MesSunat["rentas"] = [
        { currency: "USD", baseCents: 100_00, estimadoCents: 5_00 },
      ];
      const sunat: MesSunat["sunat"] = { sinPago, pagos: [{ currency: "PEN", amountCents: 50_00 }] };

      expect(estados({ rentas, sunat }, sinPago)).toEqual({ PEN: "pagado", USD: sinPago });
    },
  );
});

describe("getResumenSunatAnual", () => {
  it("da 12 filas por moneda, con ceros en los meses sin datos", async () => {
    const [pen, usd] = await getResumenSunatAnual(ctx, 2026, {}, HOY);

    expect([pen.currency, usd.currency]).toEqual(["PEN", "USD"]);
    expect(pen.filas.map((fila) => fila.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(pen.filas[0]).toMatchObject({
      baseCents: 0,
      estimadoCents: 0,
      sunat: { pagadoCents: 0, diferenciaCents: 0 },
    });
  });

  it("compara lo pagado con el estimado y muestra el estado del mes", async () => {
    const [pen] = await getResumenSunatAnual(ctx, 2026, {}, HOY);

    expect(pen.filas[8]).toEqual({
      month: 9,
      baseCents: 123_450,
      estimadoCents: 6_200,
      sunat: { pagadoCents: 5_000, diferenciaCents: -1_200 },
      estado: "pagado",
    });
    expect(pen.filas[9].estado).toBe("sin deuda");
    expect(pen.filas[11].estado).toBe("sin deuda");
  });

  it("no marca como pagada la moneda con estimado y sin pago propio", async () => {
    const [, usd] = await getResumenSunatAnual(ctx, 2026, {}, HOY);

    expect(usd.filas[8]).toMatchObject({ estimadoCents: 2_500, estado: "sin fecha" });
  });

  it("totaliza el año por moneda sin sumar PEN con USD", async () => {
    const [pen, usd] = await getResumenSunatAnual(ctx, 2026, {}, HOY);

    expect(pen.total).toEqual({
      baseCents: 123_450,
      estimadoCents: 6_200,
      sunat: { pagadoCents: 5_000, diferenciaCents: -1_200 },
    });
    expect(usd.total).toEqual({
      baseCents: 50_000,
      estimadoCents: 2_500,
      sunat: { pagadoCents: 0, diferenciaCents: -2_500 },
    });
  });

  it("filtrado por edificio deja solo sus cobros y omite el pago del 1683", async () => {
    const monedas = await getResumenSunatAnual(ctx, 2026, { propertyId: norte.id }, HOY);

    expect(monedas.map((moneda) => moneda.currency)).toEqual(["PEN"]);
    expect(monedas[0].total).toEqual({ baseCents: 123_450, estimadoCents: 6_200, sunat: null });
    expect(monedas[0].filas[8]).toMatchObject({ sunat: null, estado: null });
  });

  it("un año sin datos deja solo la tabla en soles en cero", async () => {
    const monedas = await getResumenSunatAnual(ctx, 2024, {}, HOY);

    expect(monedas.map((moneda) => moneda.currency)).toEqual(["PEN"]);
    expect(monedas[0].total.baseCents).toBe(0);
  });
});

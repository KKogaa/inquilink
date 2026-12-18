import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoGrupo } from "@/lib/grupo";
import { crearCtxDePrueba } from "./aislamiento/helpers/ctx-de-prueba";
import { CrossPropertyLeaseError, leaseDatesOverlap, LeaseOverlapError } from "../domain";

const requireGrupo = vi.hoisted(() => vi.fn());
vi.mock("../auth", async () => {
  class UnauthorizedError extends Error {}
  return { requireGrupo, UnauthorizedError };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

const dir = mkdtempSync(join(tmpdir(), "inquilink-test-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;
delete process.env.DATABASE_AUTH_TOKEN;

const { db } = await import("../db");
const { startLease } = await import("../queries");
const { newLeaseSchema } = await import("../contratos");
const { createLeaseAction } = await import("../../app/contratos/actions");
const { UnauthorizedError } = await import("../auth");

const day = (iso: string) => new Date(iso);

let ctx: ContextoGrupo;

beforeAll(async () => {
  const client = createClient({ url: process.env.DATABASE_URL! });
  const migrations = join(process.cwd(), "prisma/migrations");
  const folders = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const folder of folders) {
    await client.executeMultiple(readFileSync(join(migrations, folder, "migration.sql"), "utf8"));
  }
  client.close();
  ctx = await crearCtxDePrueba(db);
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

let unitId: string;
let tenantId: string;

beforeEach(async () => {
  requireGrupo.mockResolvedValue(ctx);
  const property = await db.property.create({
    data: {
      grupoId: ctx.grupoId,
      name: "Edificio A",
      address: "Calle 1",
      units: { create: { label: "101" } },
      tenants: { create: { fullName: "Ana Prueba" } },
    },
    include: { units: true, tenants: true },
  });
  unitId = property.units[0].id;
  tenantId = property.tenants[0].id;
});

const terms = () => ({
  unitId,
  tenantId,
  startDate: day("2027-01-01"),
  endDate: day("2027-12-31"),
  signedAt: day("2026-12-20"),
  rentCents: 180000,
  currency: "PEN" as const,
  dueDay: 5,
  depositCents: 180000,
  advanceCents: 180000,
  depositReceived: true,
  advancePaid: true,
});

async function countRecords() {
  return {
    leases: await db.lease.count({ where: { unitId } }),
    charges: await db.charge.count({ where: { lease: { unitId } } }),
    payments: await db.payment.count({ where: { lease: { unitId } } }),
    movements: await db.depositMovement.count({ where: { lease: { unitId } } }),
  };
}

const NOTHING = { leases: 0, charges: 0, payments: 0, movements: 0 };
const ONE_EACH = { leases: 1, charges: 1, payments: 1, movements: 1 };

describe("startLease", () => {
  it("crea el contrato, la garantia recibida y el pago del adelanto", async () => {
    await startLease(ctx, terms());

    expect(await countRecords()).toEqual(ONE_EACH);
    const payment = await db.payment.findFirstOrThrow({
      where: { lease: { unitId } },
      include: { charge: true },
    });
    expect(payment.amountCents).toBe(180000);
    expect(payment.charge).toMatchObject({ type: "RENT", periodYear: 2027, periodMonth: 1 });
  });

  it("no guarda nada si falla el ultimo paso", async () => {
    await db.$executeRawUnsafe(
      "CREATE TRIGGER sin_pagos BEFORE INSERT ON Payment BEGIN SELECT RAISE(ABORT, 'fallo'); END",
    );
    try {
      await expect(startLease(ctx, terms())).rejects.toThrow();
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER sin_pagos");
    }

    expect(await countRecords()).toEqual(NOTHING);
  });

  it("rechaza un segundo contrato activo que se cruza y nombra al existente", async () => {
    await startLease(ctx, terms());

    const second = startLease(ctx, { ...terms(), startDate: day("2027-12-31"), endDate: null });

    await expect(second).rejects.toThrow(LeaseOverlapError);
    await expect(second).rejects.toThrow("Ana Prueba");
    expect(await countRecords()).toEqual(ONE_EACH);
  });

  it("solo deja uno de dos altas simultaneas en la misma unidad", async () => {
    const results = await Promise.allSettled([startLease(ctx, terms()), startLease(ctx, terms())]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await countRecords()).toEqual(ONE_EACH);
  });

  it("acepta el contrato que empieza despues del activo", async () => {
    await startLease(ctx, terms());
    await startLease(ctx, { ...terms(), startDate: day("2028-01-01"), endDate: null });

    expect((await countRecords()).leases).toBe(2);
  });

  it("rechaza a un inquilino de otro edificio", async () => {
    const other = await db.property.create({
      data: { grupoId: ctx.grupoId, name: "Edificio B", address: "Calle 2", tenants: { create: { fullName: "Beto" } } },
      include: { tenants: true },
    });

    await expect(startLease(ctx, { ...terms(), tenantId: other.tenants[0].id })).rejects.toThrow(
      CrossPropertyLeaseError,
    );
    expect(await countRecords()).toEqual(NOTHING);
  });
});

describe("createLeaseAction", () => {
  function formData(change: Record<string, string> = {}) {
    const data = new FormData();
    const fields = {
      unitId,
      tenantId,
      startDate: "2027-01-01",
      endDate: "",
      signedAt: "2026-12-20",
      rent: "1800",
      currency: "PEN",
      dueDay: "5",
      deposit: "1800",
      advance: "1800",
      depositReceived: "on",
      advancePaid: "on",
      method: "TRANSFER",
      ...change,
    };
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    return data;
  }

  it("crea el contrato y lleva a su detalle", async () => {
    await expect(createLeaseAction(formData())).rejects.toThrow(/^redirect:\/contratos\/.+/);
    expect(await countRecords()).toEqual(ONE_EACH);
  });

  it("devuelve el error de validacion sin guardar nada", async () => {
    await expect(createLeaseAction(formData({ rent: "0" }))).resolves.toEqual({
      error: "El alquiler debe ser mayor a cero",
    });
    expect(await countRecords()).toEqual(NOTHING);
  });

  it("devuelve el cruce de fechas como error del formulario", async () => {
    await startLease(ctx, terms());

    const result = await createLeaseAction(formData());

    expect(result.error).toContain("Ana Prueba");
    expect(await countRecords()).toEqual(ONE_EACH);
  });

  it("no crea nada para una cuenta sin acceso", async () => {
    requireGrupo.mockRejectedValueOnce(new UnauthorizedError("Sin acceso"));

    await expect(createLeaseAction(formData())).resolves.toEqual({ error: "Sin acceso" });
    expect(await countRecords()).toEqual(NOTHING);
  });
});

describe("leaseDatesOverlap", () => {
  const year = { startDate: day("2027-01-01"), endDate: day("2027-12-31") };

  it("trata como abierto el contrato sin fin", () => {
    const open = { startDate: day("2026-01-01"), endDate: null };
    expect(leaseDatesOverlap(open, year)).toBe(true);
    expect(leaseDatesOverlap(year, open)).toBe(true);
  });

  it("no cruza contratos consecutivos", () => {
    const next = { startDate: day("2028-01-01"), endDate: null };
    expect(leaseDatesOverlap(year, next)).toBe(false);
  });
});

describe("newLeaseSchema", () => {
  const form = {
    unitId: "u",
    tenantId: "t",
    startDate: "2027-01-01",
    endDate: "",
    signedAt: "2026-12-20",
    rent: "1,800.50",
    currency: "USD",
    dueDay: "5",
    deposit: "",
    advance: "900",
    advancePaid: "on",
    method: "YAPE",
  };

  it("convierte montos a centimos y lee las casillas", () => {
    expect(newLeaseSchema.parse(form)).toMatchObject({
      rentCents: 180050,
      depositCents: 0,
      advanceCents: 90000,
      endDate: null,
      depositReceived: false,
      advancePaid: true,
    });
  });

  it.each([
    [{ rent: "0" }, "El alquiler debe ser mayor a cero"],
    [{ rent: "abc" }, 'Monto invalido: "abc"'],
    [{ dueDay: "32" }, "El dia de vencimiento va de 1 a 31"],
    [{ endDate: "2026-12-31" }, "La fecha de fin no puede ser anterior a la de inicio"],
  ])("rechaza %o", (change, message) => {
    const result = newLeaseSchema.safeParse({ ...form, ...change });
    expect(result.error?.issues[0]?.message).toBe(message);
  });
});

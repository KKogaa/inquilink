import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoGrupo } from "@/lib/grupo";
import { crearCtxDePrueba } from "./aislamiento/helpers/ctx-de-prueba";

const sesion = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("../auth", () => ({ requireGrupo: async () => sesion.ctx, UnauthorizedError: class extends Error {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const dir = mkdtempSync(join(tmpdir(), "inquilink-test-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;
delete process.env.DATABASE_AUTH_TOKEN;

const { db } = await import("../db");
const { registerDepositMovement, registerMoveOut, registerPayment } = await import("../../app/actions");
const { prepararMovimientoGarantia } = await import("../garantia");
const { prepararSalida } = await import("../salida");
const { prepararPago } = await import("../pagos");

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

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
  sesion.ctx = ctx;
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  await db.lease.deleteMany();
  await db.property.deleteMany();
  await db.property.create({
    data: {
      grupoId: ctx.grupoId,
      id: "p",
      name: "Edificio",
      address: "Calle 1",
      units: { create: { id: "u", label: "101" } },
      tenants: { create: { id: "t", fullName: "Inquilino de prueba" } },
    },
  });
  await db.lease.create({
    data: {
      id: "l",
      unitId: "u",
      tenantId: "t",
      startDate: new Date("2027-01-01"),
      rentCents: 50000,
      currency: "USD",
      dueDay: 5,
    },
  });
});

const movimiento = {
  leaseId: "l",
  occurredAt: "2027-01-02",
  method: "CASH",
};

describe("garantia", () => {
  it("registra la garantia recibida en la moneda del contrato", async () => {
    const result = await registerDepositMovement(
      form({ ...movimiento, type: "RECEIVED", amount: "500.00" }),
    );
    expect(result).toEqual({ ok: true });
    const rows = await db.depositMovement.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amountCents: 50000, currency: "USD", type: "RECEIVED", reference: null });
  });

  it("rechaza devolver mas de lo que hay en custodia", async () => {
    await registerDepositMovement(form({ ...movimiento, type: "RECEIVED", amount: "100" }));
    const result = await registerDepositMovement(
      form({ ...movimiento, type: "REFUNDED", amount: "150" }),
    );
    expect(result).toEqual({ ok: false, error: "Solo hay 100.00 USD en custodia" });
    expect(await db.depositMovement.count()).toBe(1);
  });

  it("rechaza un contrato inexistente", async () => {
    const result = await registerDepositMovement(
      form({ ...movimiento, leaseId: "nada", type: "RECEIVED", amount: "100" }),
    );
    expect(result).toEqual({ ok: false, error: "El contrato no existe" });
  });

  it("rechaza un monto de cero", async () => {
    const result = await registerDepositMovement(
      form({ ...movimiento, type: "RECEIVED", amount: "0" }),
    );
    expect(result).toEqual({ ok: false, error: "El monto debe ser mayor a cero" });
  });

  it("prepararMovimientoGarantia no escribe", async () => {
    const result = await prepararMovimientoGarantia(ctx, {
      ...movimiento,
      type: "RECEIVED",
      amount: "100",
      method: "CASH",
    });
    expect(result).toMatchObject({ ok: true, valor: { amountCents: 10000, currency: "USD" } });
    expect(await db.depositMovement.count()).toBe(0);
  });
});

describe("salida", () => {
  it("termina el contrato y usa la fecha de salida como fin si no habia", async () => {
    const result = await registerMoveOut(form({ leaseId: "l", movedOutAt: "2027-06-30" }));
    expect(result).toEqual({ ok: true });
    const lease = await db.lease.findUniqueOrThrow({ where: { id: "l" } });
    expect(lease.status).toBe("ENDED");
    expect(lease.movedOutAt?.toISOString().slice(0, 10)).toBe("2027-06-30");
    expect(lease.endDate?.toISOString().slice(0, 10)).toBe("2027-06-30");
    expect(lease.noticeGivenAt).toBeNull();
  });

  it("conserva el fin de contrato y el preaviso previos", async () => {
    await db.lease.update({
      where: { id: "l" },
      data: { endDate: new Date("2027-12-31"), noticeGivenAt: new Date("2027-05-01") },
    });
    await registerMoveOut(form({ leaseId: "l", movedOutAt: "2027-06-30", noticeGivenAt: "" }));
    const lease = await db.lease.findUniqueOrThrow({ where: { id: "l" } });
    expect(lease.endDate?.toISOString().slice(0, 10)).toBe("2027-12-31");
    expect(lease.noticeGivenAt?.toISOString().slice(0, 10)).toBe("2027-05-01");
  });

  it("guarda el preaviso recibido", async () => {
    await registerMoveOut(form({ leaseId: "l", movedOutAt: "2027-06-30", noticeGivenAt: "2027-05-15" }));
    const lease = await db.lease.findUniqueOrThrow({ where: { id: "l" } });
    expect(lease.noticeGivenAt?.toISOString().slice(0, 10)).toBe("2027-05-15");
  });

  it("rechaza un contrato inexistente", async () => {
    const result = await registerMoveOut(form({ leaseId: "nada", movedOutAt: "2027-06-30" }));
    expect(result).toEqual({ ok: false, error: "El contrato no existe" });
  });

  it("prepararSalida no escribe", async () => {
    const result = await prepararSalida(ctx, { leaseId: "l", movedOutAt: "2027-06-30" });
    expect(result.ok).toBe(true);
    const lease = await db.lease.findUniqueOrThrow({ where: { id: "l" } });
    expect(lease.status).not.toBe("ENDED");
  });
});

describe("pagos", () => {
  it("prepararPago rechaza otra moneda y no escribe", async () => {
    const result = await prepararPago(ctx, {
      leaseId: "l",
      paidAt: "2027-03-05",
      amount: "100",
      currency: "PEN",
      method: "CASH",
      period: { year: 2027, month: 3 },
    });
    expect(result).toEqual({ ok: false, error: "El contrato esta en USD: registra el pago en esa moneda" });
    expect(await db.payment.count()).toBe(0);
  });

  it("registerPayment guarda el pago", async () => {
    const result = await registerPayment(
      form({ leaseId: "l", paidAt: "2027-03-05", amount: "500", currency: "USD", method: "CASH", period: "2027-03" }),
    );
    expect(result).toEqual({ ok: true });
    expect(await db.payment.count()).toBe(1);
  });
});

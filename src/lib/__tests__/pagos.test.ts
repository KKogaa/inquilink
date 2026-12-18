import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { renderToStaticMarkup } from "react-dom/server";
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
const { generateRentCharges, getDepositRows, getLeaseRowsForPeriod } = await import("../queries");
const { registerPayment } = await import("../../app/actions");
const { default: LeasePage } = await import("../../app/contratos/[id]/page");

const march = { year: 2027, month: 3 };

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

function pay(currency: string, month = "2027-03") {
  const formData = new FormData();
  const fields = { leaseId: "l", paidAt: "2027-02-28", amount: "500", currency, method: "TRANSFER", period: month };
  for (const [name, value] of Object.entries(fields)) formData.set(name, value);
  return registerPayment(formData);
}

const marchRow = async () => (await getLeaseRowsForPeriod(ctx, march))[0];

describe("moneda del pago", () => {
  it("rechaza un pago en otra moneda que la del cargo y no guarda nada", async () => {
    await generateRentCharges(ctx, march);

    const result = await pay("PEN");

    expect(result).toEqual({ ok: false, error: expect.stringContaining("esta en USD") });
    expect(await db.payment.count()).toBe(0);
  });

  it("sin cargo generado rechaza un pago en otra moneda que la del contrato", async () => {
    const result = await pay("PEN");

    expect(result).toEqual({ ok: false, error: expect.stringContaining("El contrato esta en USD") });
    expect(await db.payment.count()).toBe(0);
  });

  it("no cuenta pagos ya guardados en otra moneda", async () => {
    await generateRentCharges(ctx, { year: 2027, month: 1 });
    await generateRentCharges(ctx, march);
    const charges = await db.charge.findMany();
    await db.payment.createMany({
      data: charges.map((charge) => ({
        leaseId: "l",
        chargeId: charge.id,
        paidAt: new Date("2027-03-01"),
        amountCents: 50000,
        currency: "PEN",
      })),
    });
    await db.lease.update({ where: { id: "l" }, data: { advanceCents: 50000 } });

    expect(await marchRow()).toMatchObject({ paidCents: 0 });
    expect((await getDepositRows(ctx))[0]).toMatchObject({ debtCents: 100000, advancePaidCents: 0 });
    const page = await LeasePage({ params: Promise.resolve({ id: "l" }), searchParams: Promise.resolve({}) });
    const html = renderToStaticMarkup(page);
    expect(html).toMatch(/Pagado USD\s0\.00/);
    expect(html).not.toMatch(/Pagado USD\s500/);
  });
});

describe("pago anterior al cargo", () => {
  it("se enlaza al generar el cargo de su mes", async () => {
    await pay("USD");

    await generateRentCharges(ctx, march);

    expect(await marchRow()).toMatchObject({ paidCents: 50000, status: "PAID" });
  });

  it("no se enlaza a otro mes ni en otra moneda", async () => {
    await pay("USD", "2027-04");
    await db.payment.create({
      data: {
        leaseId: "l",
        paidAt: new Date("2027-02-28"),
        amountCents: 50000,
        currency: "PEN",
        periodYear: 2027,
        periodMonth: 3,
      },
    });

    await generateRentCharges(ctx, march);

    expect(await db.payment.count({ where: { chargeId: null } })).toBe(2);
    expect(await marchRow()).toMatchObject({ paidCents: 0 });
  });
});

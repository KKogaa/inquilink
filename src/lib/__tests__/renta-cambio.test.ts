import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoGrupo } from "@/lib/grupo";
import { crearCtxDePrueba } from "./aislamiento/helpers/ctx-de-prueba";
import { rentaVigente } from "../domain";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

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
const { generateRentCharges, getLeaseRowsForPeriod, startLease } = await import("../queries");
const { changeRentAction } = await import("../../app/contratos/[id]/renta/actions");
const { currentRentCents, getRentHistory } = await import("../renta-cambio");
const { RentHistorySection } = await import("../../app/contratos/[id]/renta/rent-history");
const { default: TenantHistoryPage } = await import("../../app/inquilinos/[id]/page");
const { default: EditLeasePage } = await import("../../app/contratos/[id]/editar/page");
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

let leaseId: string;

beforeEach(async () => {
  await db.lease.deleteMany();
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
  ({ id: leaseId } = await startLease(ctx, {
    unitId: property.units[0].id,
    tenantId: property.tenants[0].id,
    startDate: day("2027-01-15"),
    signedAt: day("2027-01-10"),
    rentCents: 100000,
    currency: "PEN",
    dueDay: 5,
  }));
  requireGrupo.mockReset();
  requireGrupo.mockResolvedValue(ctx);
});

const generate = (...months: number[]) =>
  Promise.all(months.map((month) => generateRentCharges(ctx, { year: 2027, month })));

async function amounts() {
  const charges = await db.charge.findMany({ where: { leaseId }, orderBy: { periodMonth: "asc" } });
  return charges.map((charge) => [charge.periodMonth, charge.amountCents]);
}

function change(period: string, rent: string, charges?: "update" | "keep") {
  const formData = new FormData();
  Object.entries({ leaseId, period, rent, ...(charges ? { charges } : {}) }).forEach(([key, value]) =>
    formData.set(key, value),
  );
  return changeRentAction(formData);
}

const saved = () => `redirect:/contratos/${leaseId}`;

describe("rentaVigente", () => {
  it("usa el ultimo cambio que ya rige, sin importar el orden", () => {
    const lease = {
      rentCents: 100,
      rentChanges: [
        { effectiveYear: 2028, effectiveMonth: 1, rentCents: 300 },
        { effectiveYear: 2027, effectiveMonth: 6, rentCents: 200 },
      ],
    };

    expect(rentaVigente(lease, { year: 2027, month: 5 })).toBe(100);
    expect(rentaVigente(lease, { year: 2027, month: 6 })).toBe(200);
    expect(rentaVigente(lease, { year: 2028, month: 2 })).toBe(300);
  });
});

describe("cambio de alquiler a mitad del contrato", () => {
  it("cobra el nuevo monto desde el mes de vigencia y no toca los anteriores", async () => {
    await generate(2);

    await expect(change("2027-03", "1,200.50")).rejects.toThrow(saved());
    await generate(3, 4);

    expect(await amounts()).toEqual([[2, 100000], [3, 120050], [4, 120050]]);
    const [row] = await getLeaseRowsForPeriod(ctx, { year: 2027, month: 5 });
    expect(row.chargedCents).toBe(120050);
  });

  it("avisa que cargos existen y no guarda hasta recibir respuesta", async () => {
    await generate(2, 3, 4);

    const state = await change("2027-03", "1200");

    expect(state).toEqual({
      charges: [
        { period: "marzo 2027", amountCents: 100000, currency: "PEN", hasPayments: false },
        { period: "abril 2027", amountCents: 100000, currency: "PEN", hasPayments: false },
      ],
    });
    expect(await db.rentChange.count()).toBe(0);
  });

  it("actualiza solo los cargos sin pagos, aunque el pago sea parcial", async () => {
    await generate(3, 4);
    const march = await db.charge.findFirstOrThrow({ where: { leaseId, periodMonth: 3 } });
    await db.payment.create({
      data: { leaseId, chargeId: march.id, paidAt: day("2027-03-05"), amountCents: 1 },
    });

    await expect(change("2027-03", "1200", "update")).rejects.toThrow(saved());

    expect(await amounts()).toEqual([[3, 100000], [4, 120000]]);
  });

  it("deja los cargos como estan si asi se pide", async () => {
    await generate(3);

    await expect(change("2027-03", "1200", "keep")).rejects.toThrow(saved());

    expect(await amounts()).toEqual([[3, 100000]]);
  });

  it("respeta un cambio posterior ya registrado", async () => {
    await expect(change("2027-05", "1500")).rejects.toThrow(saved());
    await generate(4, 5);

    await expect(change("2027-03", "1200", "update")).rejects.toThrow(saved());

    expect(await amounts()).toEqual([[4, 120000], [5, 150000]]);
  });

  it("corrige el monto al registrar de nuevo el mismo mes", async () => {
    await expect(change("2027-03", "1200")).rejects.toThrow(saved());
    await expect(change("2027-03", "1300")).rejects.toThrow(saved());

    expect(await db.rentChange.findMany()).toMatchObject([{ rentCents: 130000 }]);
  });
});

describe("historial y alquiler vigente", () => {
  it("lista el alquiler inicial y cada cambio en orden de vigencia", async () => {
    await expect(change("2027-06", "1500")).rejects.toThrow(saved());
    await expect(change("2027-03", "1200")).rejects.toThrow(saved());

    const history = (await getRentHistory(ctx, leaseId))!;
    const html = renderToStaticMarkup(createElement(RentHistorySection, { history }));

    expect(html).toMatch(/enero 2027 \(inicial\).*1,000\.00.*marzo 2027.*1,200\.00.*junio 2027.*1,500\.00/);
  });

  it("cambia de mes segun la hora de Lima", () => {
    const lease = {
      rentCents: 100,
      rentChanges: [{ effectiveYear: 2027, effectiveMonth: 3, rentCents: 200 }],
    };

    expect(currentRentCents(lease, new Date("2027-03-01T04:59:00Z"))).toBe(100);
    expect(currentRentCents(lease, new Date("2027-03-01T05:00:00Z"))).toBe(200);
  });

  it("muestra el alquiler vigente en la edicion del contrato", async () => {
    await db.lease.update({ where: { id: leaseId }, data: { startDate: day("2020-01-01") } });
    await expect(change("2020-02", "1200")).rejects.toThrow(saved());

    const page = await EditLeasePage({
      params: Promise.resolve({ id: leaseId }),
      searchParams: Promise.resolve({}),
    });

    expect(renderToStaticMarkup(page)).toContain("1,200.00");
  });

  it("muestra el alquiler vigente en el historial del inquilino", async () => {
    await db.lease.update({ where: { id: leaseId }, data: { startDate: day("2020-01-01") } });
    await expect(change("2020-02", "1200")).rejects.toThrow(saved());
    const { tenantId } = await db.lease.findUniqueOrThrow({ where: { id: leaseId } });

    const page = await TenantHistoryPage({
      params: Promise.resolve({ id: tenantId }),
      searchParams: Promise.resolve({}),
    });

    expect(renderToStaticMarkup(page)).toContain("1,200.00");
  });
});

describe("validaciones", () => {
  it.each([
    ["2026-12", "1200", "antes del inicio"],
    ["2027-03", "0", "mayor a cero"],
    ["2027-03", "-5", "mayor a cero"],
    ["2027-03", "abc", "Monto invalido"],
    ["", "1200", "Elige el mes"],
  ])("rechaza mes %j y monto %j", async (period, rent, message) => {
    expect(await change(period, rent)).toEqual({ error: expect.stringContaining(message) });
    expect(await db.rentChange.count()).toBe(0);
  });

  it("acepta el mes en que inicia el contrato", async () => {
    await expect(change("2027-01", "1200")).rejects.toThrow(saved());
  });

  it("rechaza un contrato terminado", async () => {
    await db.lease.update({ where: { id: leaseId }, data: { status: "ENDED" } });

    expect(await change("2027-03", "1200")).toEqual({ error: expect.stringContaining("activo") });
  });

  it("no guarda nada sin acceso", async () => {
    requireGrupo.mockRejectedValue(new UnauthorizedError("No autorizado"));

    expect(await change("2027-03", "1200")).toEqual({ error: "No autorizado" });
    expect(await db.rentChange.count()).toBe(0);
  });
});

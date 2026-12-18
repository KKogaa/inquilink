import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ContextoGrupo } from "@/lib/grupo";
import { crearCtxDePrueba } from "@/lib/__tests__/aislamiento/helpers/ctx-de-prueba";

const dir = mkdtempSync(join(tmpdir(), "inquilink-"));
const url = `file:${join(dir, "test.db")}`;
vi.stubEnv("DATABASE_URL", url);
const sesion = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/auth", () => ({ requireGrupo: async () => sesion.ctx, UnauthorizedError: class extends Error {} }));

const { db } = await import("@/lib/db");
const { getTenantHistory, totalsByCurrency } = await import("@/lib/inquilino-historial");
const { default: TenantHistoryPage } = await import("../[id]/page");

const MIGRATIONS = join(process.cwd(), "prisma/migrations");

let ctx: ContextoGrupo;

beforeAll(async () => {
  const client = createClient({ url });
  const sql = readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => readFileSync(join(MIGRATIONS, entry.name, "migration.sql"), "utf8"))
    .join("\n");
  await client.executeMultiple(sql);
  client.close();
  ctx = await crearCtxDePrueba(db);
  sesion.ctx = ctx;

  await db.property.createMany({
    data: [
      { id: "a", grupoId: ctx.grupoId, name: "Edificio A", address: "Calle 1" },
      { id: "b", grupoId: ctx.grupoId, name: "Edificio B", address: "Calle 2" },
    ],
  });
  await db.unit.createMany({
    data: [
      { id: "u1", propertyId: "a", label: "101" },
      { id: "u2", propertyId: "a", label: "202" },
    ],
  });
  await db.tenant.createMany({
    data: [
      { id: "ana-a", propertyId: "a", fullName: "Ana", docNumber: "11111111" },
      { id: "ana-b", propertyId: "b", fullName: "Ana B", docNumber: "11111111" },
      { id: "ce", propertyId: "b", fullName: "Otro tipo", docType: "CE", docNumber: "11111111" },
    ],
  });
  await db.lease.create({
    data: {
      id: "pen",
      unitId: "u1",
      tenantId: "ana-a",
      startDate: new Date("2025-01-01"),
      rentCents: 100000,
      charges: {
        create: {
          periodYear: 2025,
          periodMonth: 1,
          dueDate: new Date("2025-01-05"),
          amountCents: 100000,
        },
      },
      depositMovements: {
        create: [
          { occurredAt: new Date("2025-01-01"), amountCents: 100000 },
          { type: "RETAINED", occurredAt: new Date("2025-02-01"), amountCents: 20000 },
        ],
      },
    },
    include: { charges: true },
  });
  const charge = await db.charge.findFirstOrThrow({ where: { leaseId: "pen" } });
  await db.payment.create({
    data: { leaseId: "pen", chargeId: charge.id, paidAt: new Date("2025-01-04"), amountCents: 40000 },
  });
  await db.lease.create({
    data: {
      unitId: "u2",
      tenantId: "ana-a",
      startDate: new Date("2026-01-01"),
      rentCents: 50000,
      currency: "USD",
      payments: {
        create: { paidAt: new Date("2026-01-02"), amountCents: 50000, currency: "USD" },
      },
    },
  });
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function render(id: string) {
  const page = await TenantHistoryPage({
    params: Promise.resolve({ id }),
    searchParams: Promise.resolve({}),
  });
  return renderToStaticMarkup(page);
}

describe("historial del inquilino", () => {
  it("separa los totales por moneda", async () => {
    const history = await getTenantHistory(ctx, "ana-a");

    expect(totalsByCurrency(history!.tenant.leases)).toEqual([
      { currency: "PEN", paidCents: 40000, debtCents: 60000, heldCents: 80000 },
      { currency: "USD", paidCents: 50000, debtCents: 0, heldCents: 0 },
    ]);
  });

  it("no salda un cargo con un pago en otra moneda", () => {
    const usd = { currency: "USD", amountCents: 90000 };
    const charge = { ...usd, payments: [{ currency: "PEN", amountCents: 90000 }] };

    const totals = totalsByCurrency([
      { charges: [charge], payments: charge.payments, depositMovements: [] },
    ]);

    expect(totals).toEqual([
      { currency: "PEN", paidCents: 90000, debtCents: 0, heldCents: 0 },
      { currency: "USD", paidCents: 0, debtCents: 90000, heldCents: 0 },
    ]);
  });

  it("muestra cada contrato con sus cargos, pagos y garantia", async () => {
    const html = await render("ana-a");

    for (const text of ["101", "202", "Alquiler", "Vencido", "Retenida", "en custodia"]) {
      expect(html).toContain(text);
    }
  });

  it("enlaza la ficha del mismo documento en otro edificio, sin mezclar tipos", async () => {
    const html = await render("ana-a");

    expect(html).toContain('href="/inquilinos/ana-b"');
    expect(html).not.toContain('href="/inquilinos/ce"');
    expect(await render("ana-b")).toContain('href="/inquilinos/ana-a"');
  });

  it("muestra un estado vacio sin contratos", async () => {
    expect(await render("ana-b")).toContain("todavia no tiene contratos");
  });

  it("muestra el comportamiento de pago, con estado vacio sin cargos vencidos", async () => {
    const html = await render("ana-a");
    expect(html).toContain("Comportamiento de pago");
    expect(html).toContain("Deuda vencida");
    const empty = await render("ana-b");
    expect(empty).toContain("Aun no hay cargos vencidos");
    expect(empty).not.toContain("0%");
  });

  it("responde 404 si el inquilino no existe", async () => {
    await expect(render("nadie")).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });
});

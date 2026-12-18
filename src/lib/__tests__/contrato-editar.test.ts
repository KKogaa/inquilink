import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ContextoGrupo } from "@/lib/grupo";
import { crearCtxDePrueba } from "./aislamiento/helpers/ctx-de-prueba";

const dir = mkdtempSync(join(tmpdir(), "inquilink-"));
const url = `file:${join(dir, "test.db")}`;
vi.stubEnv("DATABASE_URL", url);

const { db } = await import("../db");
const { createLease, generateRentCharges } = await import("../queries");
const { leaseEditSchema, updateLeaseTerms } = await import("../contrato-editar");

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

  await db.property.create({ data: { grupoId: ctx.grupoId, id: "p", name: "P", address: "Calle 1" } });
  await db.tenant.create({ data: { id: "t", propertyId: "p", fullName: "Ana" } });
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function lease(unit: string, startDate: string, endDate: string | null = null) {
  await db.unit.upsert({
    where: { id: unit },
    create: { id: unit, propertyId: "p", label: unit },
    update: {},
  });
  return createLease(ctx, {
    unitId: unit,
    tenantId: "t",
    startDate: new Date(startDate),
    endDate: endDate ? new Date(endDate) : null,
    rentCents: 150000,
    currency: "PEN",
    dueDay: 5,
  });
}

const form = {
  endDate: "2027-12-31",
  signedAt: "2025-12-20",
  dueDay: "10",
  noticeDays: "60",
  notes: "  Incluye cochera  ",
};

const edit = (overrides: Record<string, string> = {}) =>
  leaseEditSchema.parse({ ...form, ...overrides });

const stored = (id: string) => db.lease.findUniqueOrThrow({ where: { id } });

describe("edicion de contrato", () => {
  it("guarda fin, vencimiento, preaviso, firma y notas", async () => {
    const { id } = await lease("101", "2026-01-01");

    expect(await updateLeaseTerms(ctx, id, edit())).toEqual({ ok: true });
    expect(await stored(id)).toMatchObject({
      endDate: new Date("2027-12-31"),
      signedAt: new Date("2025-12-20"),
      dueDay: 10,
      noticeDays: 60,
      notes: "Incluye cochera",
    });

    await updateLeaseTerms(ctx, id, edit({ endDate: "", signedAt: "", notes: " " }));
    expect(await stored(id)).toMatchObject({ endDate: null, signedAt: null, notes: null });
  });

  it("descarta renta, moneda, unidad e inquilino aunque lleguen en el formulario", () => {
    const parsed = edit({ rent: "1", currency: "USD", unitId: "x", tenantId: "y" });
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(form).sort());
  });

  it("rechaza un fin anterior al inicio sin guardar nada", async () => {
    const { id } = await lease("102", "2026-03-01");

    expect(await updateLeaseTerms(ctx, id, edit({ endDate: "2026-02-28" }))).toEqual({
      ok: false,
      error: "La fecha de fin no puede ser anterior a la de inicio",
    });
    expect(await stored(id)).toMatchObject({ endDate: null, dueDay: 5, notes: null });
  });

  it("no deja alargar un contrato sobre el siguiente de la misma unidad", async () => {
    const { id } = await lease("103", "2026-01-01", "2026-06-30");
    await lease("103", "2026-07-01");

    const result = await updateLeaseTerms(ctx, id, edit({ endDate: "2026-07-01" }));
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("contrato activo") });
    expect((await stored(id)).endDate).toEqual(new Date("2026-06-30"));
  });

  it("aplica el nuevo vencimiento solo a los cargos generados despues", async () => {
    const { id } = await lease("104", "2026-01-01");
    await generateRentCharges(ctx, { year: 2026, month: 1 });
    await updateLeaseTerms(ctx, id, edit({ dueDay: "20" }));
    await generateRentCharges(ctx, { year: 2026, month: 1 });
    await generateRentCharges(ctx, { year: 2026, month: 2 });

    const charges = await db.charge.findMany({
      where: { leaseId: id },
      orderBy: { periodMonth: "asc" },
    });
    expect(charges.map((charge) => charge.dueDate)).toEqual([
      new Date("2026-01-05"),
      new Date("2026-02-20"),
    ]);
  });

  it("valida el vencimiento y el preaviso", () => {
    const firstError = (overrides: Record<string, string>) =>
      leaseEditSchema.safeParse({ ...form, ...overrides }).error?.issues[0]?.message;

    expect(firstError({ dueDay: "32" })).toBe("El dia de vencimiento va de 1 a 31");
    expect(firstError({ noticeDays: "" })).toBe("Ingresa los dias de preaviso");
    expect(firstError({ noticeDays: "-1" })).toBe("El preaviso no puede ser negativo");
    expect(firstError({ noticeDays: "0" })).toBeUndefined();
  });
});

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ContextoGrupo } from "@/lib/grupo";
import { crearCtxDePrueba } from "./aislamiento/helpers/ctx-de-prueba";
import { tenantSchema, type TenantInput } from "../domain";

const dir = mkdtempSync(join(tmpdir(), "inquilink-"));
const url = `file:${join(dir, "test.db")}`;
vi.stubEnv("DATABASE_URL", url);

const { db } = await import("../db");
const { createTenant, deleteTenant, getTenantRosters, updateTenant } = await import("../tenants");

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

  await db.property.createMany({
    data: [
      { id: "a", grupoId: ctx.grupoId, name: "A", address: "Calle 1" },
      { id: "b", grupoId: ctx.grupoId, name: "B", address: "Calle 2" },
    ],
  });
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function tenant(overrides: Record<string, string> = {}): TenantInput {
  return tenantSchema.parse({ fullName: "Ana", docType: "DNI", docNumber: "11111111", ...overrides });
}

function firstError(input: Record<string, string>) {
  const parsed = tenantSchema.safeParse({ fullName: "Ana", ...input });
  return parsed.success ? null : parsed.error.issues[0]?.message;
}

describe("formato de documento", () => {
  it("exige 8 digitos al DNI y 11 al RUC", () => {
    expect(firstError({ docType: "DNI", docNumber: "1234567" })).toBe("El DNI debe tener 8 digitos");
    expect(firstError({ docType: "DNI", docNumber: "1234567A" })).toBe("El DNI debe tener 8 digitos");
    expect(firstError({ docType: "RUC", docNumber: "2051234567" })).toBe("El RUC debe tener 11 digitos");
    expect(firstError({ docType: "DNI", docNumber: " 12345678 " })).toBeNull();
    expect(firstError({ docType: "RUC", docNumber: "20512345678" })).toBeNull();
  });

  it("acepta CE y pasaporte de cualquier largo y exige un numero", () => {
    expect(firstError({ docType: "CE", docNumber: "001234567" })).toBeNull();
    expect(firstError({ docType: "PASAPORTE", docNumber: "ab123" })).toBeNull();
    expect(firstError({ docType: "PASAPORTE", docNumber: "  " })).toBe("Ingresa el numero de documento");
    expect(tenant({ docType: "PASAPORTE", docNumber: "ab123" }).docNumber).toBe("AB123");
  });
});

describe("padron por edificio", () => {
  it("rechaza el documento repetido en el edificio y lo admite en otro", async () => {
    expect(await createTenant(ctx, "a", tenant())).toEqual({ ok: true });
    expect(await createTenant(ctx, "a", tenant())).toEqual({
      ok: false,
      error: "Ya existe un inquilino con ese documento en este edificio",
    });
    expect(await createTenant(ctx, "b", tenant())).toEqual({ ok: true });

    const [roster] = await getTenantRosters(ctx, { propertyId: "a" });
    expect(roster?.tenants).toHaveLength(1);
  });

  it("no deja editar un documento hasta chocar con otro", async () => {
    await createTenant(ctx, "a", tenant({ docNumber: "22222222" }));
    const second = await db.tenant.findFirstOrThrow({ where: { docNumber: "22222222" } });

    expect((await updateTenant(ctx, second.id, tenant())).ok).toBe(false);
    expect((await updateTenant(ctx, second.id, tenant({ docNumber: "33333333" }))).ok).toBe(true);
  });

  it("informa si el edificio no existe", async () => {
    expect(await createTenant(ctx, "zzz", tenant())).toEqual({ ok: false, error: "El edificio no existe" });
  });

  it("no elimina a quien tiene contratos", async () => {
    await createTenant(ctx, "a", tenant({ docNumber: "44444444" }));
    const leased = await db.tenant.findFirstOrThrow({ where: { docNumber: "44444444" } });
    const unit = await db.unit.create({ data: { propertyId: "a", label: "101" } });
    await db.lease.create({
      data: { unitId: unit.id, tenantId: leased.id, startDate: new Date(), rentCents: 100000, status: "ENDED" },
    });

    expect(await deleteTenant(ctx, leased.id)).toEqual({
      ok: false,
      error: "No se puede eliminar: el inquilino tiene contratos",
    });
    expect(await db.tenant.count({ where: { id: leased.id } })).toBe(1);
  });

  it("elimina a quien no tiene contratos", async () => {
    await createTenant(ctx, "a", tenant({ docNumber: "55555555" }));
    const free = await db.tenant.findFirstOrThrow({ where: { docNumber: "55555555" } });

    expect(await deleteTenant(ctx, free.id)).toEqual({ ok: true });
    expect((await deleteTenant(ctx, free.id)).ok).toBe(false);
  });
});

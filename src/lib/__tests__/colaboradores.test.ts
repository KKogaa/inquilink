import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const clerk = vi.hoisted(() => ({ createInvitation: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({
  auth: Object.assign(vi.fn(), { protect: vi.fn() }),
  currentUser: vi.fn(),
  clerkClient: async () => ({ invitations: { createInvitation: clerk.createInvitation } }),
}));

const dir = mkdtempSync(join(tmpdir(), "inquilink-test-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;
delete process.env.DATABASE_AUTH_TOKEN;

const { db } = await import("../db");
const { invitarColaborador, listColaboradores } = await import("../colaboradores");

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
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.stubEnv("INQUILINK_ALLOWED_EMAILS", "dueno@ejemplo.com");
  clerk.createInvitation.mockReset().mockResolvedValue({ id: "inv_1" });
  await db.colaborador.deleteMany();
});

describe("invitarColaborador", () => {
  it("normaliza el correo, registra al colaborador pendiente y pide la invitacion a Clerk", async () => {
    const result = await invitarColaborador({ email: "  Ayuda@Ejemplo.com " }, "dueno@ejemplo.com");

    expect(result).toEqual({ ok: true });
    expect(clerk.createInvitation).toHaveBeenCalledWith({
      emailAddress: "ayuda@ejemplo.com",
      ignoreExisting: true,
      notify: true,
    });
    const [fila] = await listColaboradores();
    expect(fila).toMatchObject({
      email: "ayuda@ejemplo.com",
      invitedBy: "dueno@ejemplo.com",
      clerkInvitationId: "inv_1",
      primerAccesoAt: null,
    });
  });

  it("rechaza un correo invalido sin crear nada", async () => {
    const result = await invitarColaborador({ email: "no-es-correo" }, "dueno@ejemplo.com");
    expect(result).toMatchObject({ ok: false, error: "El correo no es valido" });
    expect(clerk.createInvitation).not.toHaveBeenCalled();
    expect(await db.colaborador.count()).toBe(0);
  });

  it("rechaza el correo de un dueno", async () => {
    const result = await invitarColaborador({ email: "DUENO@ejemplo.com" }, "dueno@ejemplo.com");
    expect(result.ok).toBe(false);
    expect(clerk.createInvitation).not.toHaveBeenCalled();
    expect(await db.colaborador.count()).toBe(0);
  });

  it("rechaza un correo ya invitado sin duplicar registro ni invitacion", async () => {
    await invitarColaborador({ email: "ayuda@ejemplo.com" }, "dueno@ejemplo.com");
    clerk.createInvitation.mockClear();

    const result = await invitarColaborador({ email: "ayuda@ejemplo.com" }, "dueno@ejemplo.com");
    expect(result).toMatchObject({ ok: false, error: "Ese correo ya fue invitado" });
    expect(clerk.createInvitation).not.toHaveBeenCalled();
    expect(await db.colaborador.count()).toBe(1);
  });

  it("si Clerk falla no deja registro y avisa en espanol", async () => {
    clerk.createInvitation.mockRejectedValue(new Error("clerk caido"));
    const result = await invitarColaborador({ email: "ayuda@ejemplo.com" }, "dueno@ejemplo.com");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/invitacion/);
    expect(await db.colaborador.count()).toBe(0);
  });
});

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const clerk = vi.hoisted(() => ({ protect: vi.fn(), currentUser: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({
  auth: Object.assign(vi.fn(), { protect: clerk.protect }),
  currentUser: clerk.currentUser,
}));

const dir = mkdtempSync(join(tmpdir(), "inquilink-test-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;
delete process.env.DATABASE_AUTH_TOKEN;

const { db } = await import("../db");
const { requireOwner, requireDueno, UnauthorizedError } = await import("../auth");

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

function sesion(email: string | null, status = "verified") {
  clerk.protect.mockResolvedValue({ userId: "user_1" });
  clerk.currentUser.mockResolvedValue({
    primaryEmailAddress: email ? { emailAddress: email, verification: { status } } : null,
  });
}

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.stubEnv("INQUILINK_ALLOWED_EMAILS", "Dueno@Ejemplo.com");
  await db.colaborador.deleteMany();
});

describe("requireOwner", () => {
  it("el correo de la lista es dueno sin consultar la tabla", async () => {
    sesion("dueno@ejemplo.com");
    expect(await requireOwner()).toEqual({ userId: "user_1", email: "dueno@ejemplo.com", rol: "OWNER" });
  });

  it("un correo invitado entra como colaborador y deja de estar pendiente", async () => {
    await db.colaborador.create({ data: { email: "ayuda@ejemplo.com", invitedBy: "dueno@ejemplo.com" } });
    sesion("Ayuda@Ejemplo.com");
    expect((await requireOwner()).rol).toBe("COLABORADOR");
    const fila = await db.colaborador.findUniqueOrThrow({ where: { email: "ayuda@ejemplo.com" } });
    expect(fila.primerAccesoAt).not.toBeNull();
  });

  it("niega a una cuenta que no esta en la lista ni invitada", async () => {
    sesion("otro@ejemplo.com");
    await expect(requireOwner()).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("niega al invitado cuyo correo principal no esta verificado", async () => {
    await db.colaborador.create({ data: { email: "ayuda@ejemplo.com", invitedBy: "x" } });
    sesion("ayuda@ejemplo.com", "unverified");
    await expect(requireOwner()).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("lista vacia fuera de produccion deja entrar como dueno", async () => {
    vi.stubEnv("INQUILINK_ALLOWED_EMAILS", "");
    sesion("cualquiera@ejemplo.com");
    expect((await requireOwner()).rol).toBe("OWNER");
  });

  it("lista vacia en produccion no deja entrar a nadie y explica por que", async () => {
    vi.stubEnv("INQUILINK_ALLOWED_EMAILS", "");
    vi.stubEnv("NODE_ENV", "production");
    await db.colaborador.create({ data: { email: "ayuda@ejemplo.com", invitedBy: "x" } });
    for (const email of ["dueno@ejemplo.com", "ayuda@ejemplo.com"]) {
      sesion(email);
      await expect(requireOwner()).rejects.toThrow(/INQUILINK_ALLOWED_EMAILS/);
    }
  });
});

describe("requireDueno", () => {
  it("deja pasar al dueno", async () => {
    sesion("dueno@ejemplo.com");
    expect((await requireDueno()).rol).toBe("OWNER");
  });

  it("niega al colaborador", async () => {
    await db.colaborador.create({ data: { email: "ayuda@ejemplo.com", invitedBy: "x" } });
    sesion("ayuda@ejemplo.com");
    await expect(requireDueno()).rejects.toBeInstanceOf(UnauthorizedError);
  });
});

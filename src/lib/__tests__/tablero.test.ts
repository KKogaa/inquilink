import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ requireGrupo: vi.fn(), UnauthorizedError: class extends Error {} }));
vi.mock("@/components/payment-form", () => ({ PaymentForm: () => null }));
// Componente async: renderToStaticMarkup no lo resuelve.
vi.mock("@/components/aviso-1683", () => ({ Aviso1683: () => null }));
vi.mock("@/components/deposit-forms", () => ({
  DepositMovementForm: () => null,
  MoveOutForm: () => null,
}));
vi.mock("@/app/actions", () => ({ generateChargesForPeriod: async () => {} }));
vi.mock("../../app/actions", () => ({ generateChargesForPeriod: async () => {} }));

const dir = mkdtempSync(join(tmpdir(), "inquilink-"));
const url = `file:${join(dir, "test.db")}`;

let Tablero: typeof import("../../app/page").default;
let db: typeof import("../db").db;

beforeAll(async () => {
  const client = createClient({ url });
  const migrations = "prisma/migrations";
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  await client.executeMultiple(
    names.map((name) => readFileSync(join(migrations, name, "migration.sql"), "utf8")).join("\n"),
  );
  client.close();

  process.env.DATABASE_URL = url;
  ({ default: Tablero } = await import("../../app/page"));
  ({ db } = await import("../db"));
  const grupo = await db.grupo.create({ data: { id: "g1", nombre: "Grupo de prueba" } });
  const { requireGrupo } = await import("@/lib/auth");
  vi.mocked(requireGrupo).mockResolvedValue({
    userId: "user_prueba",
    email: null,
    grupoId: grupo.id,
    rol: "OWNER",
    legado: false,
  });
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

async function abrirTablero() {
  const props = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };
  return renderToStaticMarkup(await Tablero(props));
}

describe("tablero en el primer arranque", () => {
  it("guia a crear el primer edificio en vez de mostrar tablas vacias", async () => {
    const html = await abrirTablero();
    expect(html).toContain('href="/edificios">Edificios para agregar sus unidades</a>');
    expect(html).toContain('href="/edificios"');
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Cobranza de");
  });

  it("guia a iniciar un contrato cuando no hay contratos activos", async () => {
    await db.property.create({ data: { id: "p1", name: "Edificio Prueba", address: "Calle 1", grupoId: "g1" } });
    const html = await abrirTablero();
    expect(html).toContain('href="/contratos/nuevo"');
    expect(html).not.toContain("<table");
  });

  it("muestra la cobranza sin guia cuando hay un contrato activo", async () => {
    await db.unit.create({ data: { id: "u1", propertyId: "p1", label: "101" } });
    await db.tenant.create({ data: { id: "t1", propertyId: "p1", fullName: "Persona Prueba" } });
    await db.lease.create({
      data: { unitId: "u1", tenantId: "t1", startDate: new Date("2026-01-01"), rentCents: 100000 },
    });
    const html = await abrirTablero();
    expect(html).toContain("Cobranza de");
    expect(html).toContain("<table");
    expect(html).not.toContain("Iniciar un contrato");
  });

  it("conserva garantias cuando el ultimo contrato ya termino", async () => {
    await db.lease.updateMany({ data: { status: "ENDED", depositCents: 100000 } });
    const html = await abrirTablero();
    expect(html).toContain('href="/contratos/nuevo"');
    expect(html).toContain("Garantias y mes adelantado");
    expect(html).toContain("<table");
  });
});

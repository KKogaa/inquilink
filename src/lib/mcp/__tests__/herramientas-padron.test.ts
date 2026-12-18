import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { beforeAll, describe, expect, it, vi } from "vitest";

const noPermitido = vi.hoisted(() => ({ activo: false }));

vi.mock("../auth", async () => {
  const { UnauthorizedError } = await import("../../auth");
  return {
    requireGrupoMcp: vi.fn(async () => {
      if (noPermitido.activo) throw new UnauthorizedError();
      return { userId: "u", email: null, grupoId: "g1", rol: "OWNER", legado: false };
    }),
  };
});

const dir = mkdtempSync(join(tmpdir(), "inquilink-mcp-padron-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;
delete process.env.DATABASE_AUTH_TOKEN;

const { db } = await import("../../db");
const { ejecutarHerramienta } = await import("../registro");
const { listarUnidades, listarInquilinos, verInquilino, listarContratosHerramienta, verContrato } =
  await import("../herramientas/padron");

const ids = { edificio: "", edificioAjeno: "", unidad: "", inquilino: "", contratoPen: "", contratoUsd: "" };

beforeAll(async () => {
  const client = createClient({ url: process.env.DATABASE_URL! });
  const migrations = join(process.cwd(), "prisma/migrations");
  for (const folder of readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()) {
    await client.executeMultiple(readFileSync(join(migrations, folder, "migration.sql"), "utf8"));
  }
  client.close();

  await db.grupo.create({ data: { id: "g1", nombre: "Grupo 1" } });
  await db.grupo.create({ data: { id: "g2", nombre: "Grupo 2" } });
  const edificio = await db.property.create({ data: { name: "Casa A", address: "Calle 1", grupoId: "g1" } });
  const ajeno = await db.property.create({ data: { name: "Ajena", address: "Calle 2", grupoId: "g2" } });
  ids.edificio = edificio.id;
  ids.edificioAjeno = ajeno.id;
  const u1 = await db.unit.create({ data: { propertyId: edificio.id, label: "101" } });
  const u2 = await db.unit.create({ data: { propertyId: edificio.id, label: "102" } });
  await db.unit.create({ data: { propertyId: edificio.id, label: "103" } });
  ids.unidad = u1.id;
  const inquilino = await db.tenant.create({ data: { propertyId: edificio.id, fullName: "Ana Perez", docNumber: "12345678" } });
  ids.inquilino = inquilino.id;
  const uAjena = await db.unit.create({ data: { propertyId: ajeno.id, label: "X1" } });
  const tAjeno = await db.tenant.create({ data: { propertyId: ajeno.id, fullName: "Ajeno", docNumber: "99999999" } });
  await db.lease.create({
    data: { unitId: uAjena.id, tenantId: tAjeno.id, startDate: new Date("2026-01-01"), rentCents: 1, currency: "PEN" },
  });
  const pen = await db.lease.create({
    data: { unitId: u1.id, tenantId: inquilino.id, startDate: new Date("2026-01-01"), rentCents: 100000, currency: "PEN", status: "ACTIVE", depositCents: 100000 },
  });
  const usd = await db.lease.create({
    data: { unitId: u2.id, tenantId: inquilino.id, startDate: new Date("2026-02-01"), rentCents: 50000, currency: "USD", status: "ENDED" },
  });
  ids.contratoPen = pen.id;
  ids.contratoUsd = usd.id;
  await db.charge.create({
    data: { leaseId: pen.id, periodYear: 2026, periodMonth: 1, dueDate: new Date("2026-01-05"), amountCents: 100000, currency: "PEN" },
  });
  await db.charge.create({
    data: { leaseId: usd.id, periodYear: 2026, periodMonth: 2, dueDate: new Date("2026-02-05"), amountCents: 50000, currency: "USD" },
  });
  await db.depositMovement.create({
    data: { leaseId: pen.id, type: "RECEIVED", occurredAt: new Date("2026-01-01"), amountCents: 100000, currency: "PEN" },
  });
});

type Def = Parameters<typeof ejecutarHerramienta>[0];
const correr = async (def: Def, args: unknown) => {
  const respuesta = await ejecutarHerramienta(def, args, {});
  const texto = respuesta.content[0].text;
  return { respuesta, datos: respuesta.isError ? texto : JSON.parse(texto) };
};

describe("listar_unidades", () => {
  it("pagina en orden natural con ocupacion", async () => {
    const { datos } = await correr(listarUnidades, { edificioId: ids.edificio, limite: 2 });
    expect(datos.total).toBe(3);
    expect(datos.elementos.map((u: { nombre: string }) => u.nombre)).toEqual(["101", "102"]);
    expect(datos.elementos[0].ocupacion.estado).toBe("OCUPADA");
    expect(datos.elementos[0].ocupacion.renta.texto).toContain("1,000.00");
    expect(datos.siguienteDesplazamiento).toBe(2);
  });

  it("un edificio ajeno responde como uno inexistente", async () => {
    const ajeno = await correr(listarUnidades, { edificioId: ids.edificioAjeno });
    const inexistente = await correr(listarUnidades, { edificioId: "no-existe" });
    expect(ajeno.datos).toEqual(inexistente.datos);
    expect(ajeno.datos.total).toBe(0);
  });

  it("rechaza un limite sobre el maximo", async () => {
    const { respuesta } = await correr(listarUnidades, { limite: 500 });
    expect(respuesta.isError).toBe(true);
  });
});

describe("listar_inquilinos y ver_inquilino", () => {
  it("lista solo los del grupo", async () => {
    const { datos } = await correr(listarInquilinos, {});
    expect(datos.elementos.map((t: { nombre: string }) => t.nombre)).toEqual(["Ana Perez"]);
    expect(datos.elementos[0].contratos).toBe(2);
  });

  it("totales por moneda sin mezclar PEN y USD", async () => {
    const { datos } = await correr(verInquilino, { inquilinoId: ids.inquilino });
    const porMoneda = Object.fromEntries(datos.totalesPorMoneda.map((t: { moneda: string }) => [t.moneda, t]));
    expect(porMoneda.PEN.deuda.cents).toBe(100000);
    expect(porMoneda.USD.deuda.cents).toBe(50000);
    expect(porMoneda.PEN.garantiaEnCustodia.cents).toBe(100000);
    expect(datos.contratos).toHaveLength(2);
  });

  it("un inquilino ajeno o inexistente da el mismo mensaje", async () => {
    const ajeno = await db.tenant.findFirstOrThrow({ where: { fullName: "Ajeno" } });
    const a = await correr(verInquilino, { inquilinoId: ajeno.id });
    const b = await correr(verInquilino, { inquilinoId: "no-existe" });
    expect(a.respuesta.isError).toBe(true);
    expect(a.datos).toEqual(b.datos);
  });
});

describe("listar_contratos y ver_contrato", () => {
  it("filtra por estado y pagina", async () => {
    const todos = await correr(listarContratosHerramienta, { limite: 1 });
    expect(todos.datos.total).toBe(2);
    expect(todos.datos.siguienteDesplazamiento).toBe(1);
    const activos = await correr(listarContratosHerramienta, { estado: "ACTIVE" });
    expect(activos.datos.elementos.map((c: { id: string }) => c.id)).toEqual([ids.contratoPen]);
    expect(activos.datos.elementos[0].renta.moneda).toBe("PEN");
  });

  it("rechaza un estado invalido", async () => {
    const { respuesta } = await correr(listarContratosHerramienta, { estado: "X" });
    expect(respuesta.isError).toBe(true);
  });

  it("detalle con garantia en custodia y cargos", async () => {
    const { datos } = await correr(verContrato, { contratoId: ids.contratoPen });
    expect(datos.garantiaEnCustodia.cents).toBe(100000);
    expect(datos.cargos.total).toBe(1);
    expect(datos.cargos.elementos[0].estado).toBe("OVERDUE");
    expect(datos.liquidacionGarantia).toBeNull();
  });

  it("un contrato ajeno responde como uno inexistente", async () => {
    const ajeno = await db.lease.findFirstOrThrow({ where: { rentCents: 1 } });
    const a = await correr(verContrato, { contratoId: ajeno.id });
    const b = await correr(verContrato, { contratoId: "no-existe" });
    expect(a.respuesta.isError).toBe(true);
    expect(a.datos).toEqual(b.datos);
  });
});

describe("autorizacion", () => {
  it("rechaza a una cuenta no permitida en cada herramienta", async () => {
    noPermitido.activo = true;
    try {
      for (const def of [listarUnidades, listarInquilinos, verInquilino, listarContratosHerramienta, verContrato]) {
        const { respuesta } = await correr(def, { inquilinoId: "x", contratoId: "x" });
        expect(respuesta.isError).toBe(true);
      }
    } finally {
      noPermitido.activo = false;
    }
  });
});

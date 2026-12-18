import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { renderToStaticMarkup } from "react-dom/server";
import type { ContextoGrupo } from "../grupo";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const carpeta = mkdtempSync(join(tmpdir(), "inquilink-"));
vi.stubEnv("DATABASE_URL", `file:${join(carpeta, "test.db")}`);
vi.mock("@/components/aviso-ruc-form", () => ({ AvisoRucForm: () => "CAMPO-RUC" }));
let ctx: ContextoGrupo;
let leaseId: string;
const { db } = await import("@/lib/db");
const { registrarPago1683 } = await import("@/lib/sunat-pago");
const { getAvisos1683 } = await import("@/lib/sunat-aviso");
const { guardarRuc, reemplazarVencimientos } = await import("@/lib/sunat-vencimiento");
const { Aviso1683 } = await import("@/components/aviso-1683");

beforeAll(async () => {
  const migraciones = "prisma/migrations";
  const sql = readdirSync(migraciones)
    .filter((nombre) => statSync(join(migraciones, nombre)).isDirectory())
    .sort()
    .map((nombre) => readFileSync(join(migraciones, nombre, "migration.sql"), "utf8"))
    .join("\n");
  const cliente = createClient({ url: `file:${join(carpeta, "test.db")}` });
  await cliente.executeMultiple(sql);
  cliente.close();
  const grupo = await db.grupo.create({ data: { nombre: "Grupo de prueba" } });
  ctx = { userId: "user_prueba", email: null, grupoId: grupo.id, rol: "OWNER", legado: false };
  const edificio = await db.property.create({ data: { name: "E", address: "Calle 1", grupoId: grupo.id } });
  const unidad = await db.unit.create({ data: { propertyId: edificio.id, label: "U1" } });
  const inquilino = await db.tenant.create({ data: { propertyId: edificio.id, fullName: "I", docNumber: "1" } });
  const contrato = await db.lease.create({
    data: { unitId: unidad.id, tenantId: inquilino.id, startDate: new Date("2026-01-01"), rentCents: 100000 },
  });
  leaseId = contrato.id;
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(carpeta, { recursive: true, force: true });
});

const enLima = (dia: string) => new Date(`${dia}T17:00:00Z`);
const cobro = (dia: string, amountCents = 100000, currency = "PEN") =>
  db.payment.create({ data: { leaseId, paidAt: new Date(dia), amountCents, currency } });
const pagar1683 = (year: number, month: number, amountCents = 5000, currency: "PEN" | "USD" = "PEN") =>
  registrarPago1683(ctx, {
    periodo: { year, month },
    currency,
    amountCents,
    paidAt: new Date("2026-12-01"),
    numeroOrden: `${year}-${month}-${currency}`,
  });
const limpiar = async () => {
  await db.payment.deleteMany({});
  await db.sunatPago.deleteMany({});
  await db.sunatVencimiento.deleteMany({});
  await db.ownerSettings.deleteMany({});
};

describe("avisos del 1683 en el tablero", () => {
  const octubre = { year: 2026, month: 10 };
  const noviembre = { year: 2026, month: 11 };
  const hoy = enLima("2026-12-15");

  beforeAll(async () => {
    await limpiar();
    await cobro("2026-10-05");
    await cobro("2026-11-05");
    await reemplazarVencimientos(ctx, 2026, [
      { month: 10, dueDate: new Date("2026-11-18") },
      { month: 11, dueDate: new Date("2026-12-18") },
    ]);
  });

  it("avisa el mes vencido y el que vence en 5 dias o menos, del mas antiguo al mas reciente", async () => {
    const { avisos, falta } = await getAvisos1683(ctx, hoy);
    expect(falta).toBeNull();
    expect(avisos).toEqual([
      { tipo: "vencido", period: octubre, dueDate: new Date("2026-11-18"), montos: [{ currency: "PEN", cents: 5000 }] },
      { tipo: "por vencer", period: noviembre, dueDate: new Date("2026-12-18"), montos: [{ currency: "PEN", cents: 5000 }] },
    ]);
  });

  it("no avisa de un mes que vence en mas de 5 dias", async () => {
    const { avisos } = await getAvisos1683(ctx, enLima("2026-12-12"));
    expect(avisos.map(({ period }) => period)).toEqual([octubre]);
  });

  it("el banner dice cuanto pagar y que mes esta vencido", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(hoy);
    const html = renderToStaticMarkup((await Aviso1683({ ctx }))!);
    vi.useRealTimers();
    expect(html).toContain("Vencido: S/");
    expect(html).toContain("de octubre");
    expect(html).toMatch(/Paga S\/[^<]*50[^<]* a SUNAT antes del/);
    expect(html).toContain('href="/sunat?periodo=2026-11"');
    expect(html.indexOf("octubre")).toBeLessThan(html.indexOf("Paga"));
  });

  it("deja de avisar de los meses pagados", async () => {
    await pagar1683(2026, 10);
    expect((await getAvisos1683(ctx, hoy)).avisos.map(({ period }) => period)).toEqual([noviembre]);
    await pagar1683(2026, 11);
    expect((await getAvisos1683(ctx, hoy)).avisos).toEqual([]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(hoy);
    expect(await Aviso1683({ ctx })).toBeNull();
    vi.useRealTimers();
  });

  it("avisa solo lo que falta cuando el pago no cubre el estimado", async () => {
    await db.sunatPago.deleteMany({ where: { periodMonth: 11 } });
    await pagar1683(2026, 11, 2000);
    const { avisos } = await getAvisos1683(ctx, hoy);
    expect(avisos[0].montos).toEqual([{ currency: "PEN", cents: 3000 }]);
  });

  it("lista cada moneda por separado", async () => {
    await db.sunatPago.deleteMany({});
    await cobro("2026-11-06", 20000, "USD");
    const { avisos } = await getAvisos1683(ctx, hoy);
    const montos = avisos.find(({ period }) => period.month === 11)!.montos;
    expect(montos.map(({ currency }) => currency)).toEqual(["PEN", "USD"]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(hoy);
    const html = renderToStaticMarkup((await Aviso1683({ ctx }))!);
    vi.useRealTimers();
    expect(html).toMatch(/USD\s10\.00/);
    expect(html.match(/<li>/g)!.length).toBe(3);
  });
});

describe("meses sin aviso", () => {
  beforeAll(limpiar);

  it("un mes sin cobros no avisa", async () => {
    await cobro("2026-09-05");
    await cobro("2026-11-05");
    await reemplazarVencimientos(ctx, 2026, [
      { month: 9, dueDate: new Date("2026-10-20") },
      { month: 10, dueDate: new Date("2026-11-18") },
      { month: 11, dueDate: new Date("2026-12-18") },
    ]);
    const { avisos } = await getAvisos1683(ctx, enLima("2026-12-15"));
    expect(avisos.map(({ period }) => period.month)).toEqual([9, 11]);
  });

  it("ignora los meses anteriores al primer cobro registrado", async () => {
    await limpiar();
    await cobro("2026-10-05");
    await reemplazarVencimientos(ctx, 2026, [{ month: 10, dueDate: new Date("2026-11-18") }]);
    const { avisos } = await getAvisos1683(ctx, enLima("2026-12-15"));
    expect(avisos.map(({ period }) => period.month)).toEqual([10]);
  });

  it("mira como maximo 12 periodos hacia atras", async () => {
    await limpiar();
    await cobro("2025-01-05");
    await guardarRuc(ctx, "20100000001");
    const { avisos } = await getAvisos1683(ctx, enLima("2026-12-15"));
    expect(avisos).toEqual([]);
    await cobro("2025-12-05");
    const { avisos: conCobro } = await getAvisos1683(ctx, enLima("2026-12-15"));
    expect(conCobro).toHaveLength(1);
    expect(conCobro[0].period).toEqual({ year: 2025, month: 12 });
  });

  it("sin cobros registrados no hay nada que avisar", async () => {
    await limpiar();
    expect(await getAvisos1683(ctx, enLima("2026-12-15"))).toEqual({ avisos: [], falta: null });
  });
});

describe("sin RUC", () => {
  beforeAll(async () => {
    await limpiar();
    await cobro("2026-11-05");
  });

  it("pide el RUC en el mismo banner", async () => {
    const { avisos, falta } = await getAvisos1683(ctx, enLima("2026-12-15"));
    expect(falta).toBe("ruc");
    expect(avisos[0]).toMatchObject({ tipo: "sin fecha" });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(enLima("2026-12-15"));
    const html = renderToStaticMarkup((await Aviso1683({ ctx }))!);
    vi.useRealTimers();
    expect(html).toContain("Agrega tu RUC para saber cuando vence");
    expect(html).toContain("CAMPO-RUC");
    expect(html).not.toContain("Configurar calendario");
  });

  it("con RUC la fecha sale del cronograma y no se pide", async () => {
    await guardarRuc(ctx, "20100000001");
    const { avisos, falta } = await getAvisos1683(ctx, enLima("2026-12-15"));
    expect(falta).toBeNull();
    expect(avisos.every(({ tipo }) => tipo !== "sin fecha")).toBe(true);
  });
});

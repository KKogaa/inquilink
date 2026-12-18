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

const dir = mkdtempSync(join(tmpdir(), "inquilink-mcp-cobranza-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;
delete process.env.DATABASE_AUTH_TOKEN;

const { db } = await import("../../db");
const { ejecutarHerramienta } = await import("../registro");
const { estadoCobranza, listarCargosHerramienta, listarPagosHerramienta, listarGarantias } = await import(
  "../herramientas/cobranza"
);
const { estimadoSunatMes, resumenSunatAnual } = await import("../herramientas/sunat");

const ids = { edificio: "", edificioAjeno: "", contratoPen: "", contratoUsd: "" };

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
  const inquilino = await db.tenant.create({ data: { propertyId: edificio.id, fullName: "Ana Perez", docNumber: "12345678" } });
  const uAjena = await db.unit.create({ data: { propertyId: ajeno.id, label: "X1" } });
  const tAjeno = await db.tenant.create({ data: { propertyId: ajeno.id, fullName: "Ajeno", docNumber: "99999999" } });
  const leaseAjeno = await db.lease.create({
    data: { unitId: uAjena.id, tenantId: tAjeno.id, startDate: new Date("2026-01-01"), rentCents: 1, currency: "PEN", status: "ACTIVE" },
  });
  await db.payment.create({
    data: { leaseId: leaseAjeno.id, paidAt: new Date("2026-01-12"), amountCents: 777, currency: "PEN" },
  });

  const pen = await db.lease.create({
    data: { unitId: u1.id, tenantId: inquilino.id, startDate: new Date("2026-01-01"), rentCents: 100000, currency: "PEN", status: "ACTIVE", depositCents: 100000 },
  });
  const usd = await db.lease.create({
    data: { unitId: u2.id, tenantId: inquilino.id, startDate: new Date("2026-01-01"), rentCents: 50000, currency: "USD", status: "ACTIVE" },
  });
  ids.contratoPen = pen.id;
  ids.contratoUsd = usd.id;

  const cargoPen = await db.charge.create({
    data: { leaseId: pen.id, periodYear: 2026, periodMonth: 1, dueDate: new Date("2026-01-05"), amountCents: 100000, currency: "PEN" },
  });
  await db.charge.create({
    data: { leaseId: pen.id, periodYear: 2026, periodMonth: 2, dueDate: new Date("2026-02-05"), amountCents: 100000, currency: "PEN" },
  });
  const cargoUsd = await db.charge.create({
    data: { leaseId: usd.id, periodYear: 2026, periodMonth: 1, dueDate: new Date("2026-01-05"), amountCents: 50000, currency: "USD" },
  });
  await db.payment.create({
    data: { leaseId: pen.id, chargeId: cargoPen.id, paidAt: new Date("2026-01-10"), amountCents: 40000, currency: "PEN", method: "YAPE" },
  });
  await db.payment.create({
    data: { leaseId: usd.id, chargeId: cargoUsd.id, paidAt: new Date("2026-01-11"), amountCents: 50000, currency: "USD", method: "TRANSFER" },
  });
  await db.depositMovement.create({
    data: { leaseId: pen.id, type: "RECEIVED", occurredAt: new Date("2026-01-01"), amountCents: 100000, currency: "PEN" },
  });
  await db.sunatPago.create({
    data: { periodYear: 2026, periodMonth: 1, currency: "PEN", amountCents: 100, paidAt: new Date("2026-02-20"), numeroOrden: "ORD-1", grupoId: "g1" },
  });
});

type Def = Parameters<typeof ejecutarHerramienta>[0];
const correr = async (def: Def, args: unknown) => {
  const respuesta = await ejecutarHerramienta(def, args, {});
  const texto = respuesta.content[0].text;
  return { respuesta, datos: respuesta.isError ? texto : JSON.parse(texto) };
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const porMoneda = (lista: { moneda: string }[]): Record<string, any> => Object.fromEntries(lista.map((t) => [t.moneda, t]));

describe("estado_cobranza", () => {
  it("totales por moneda sin mezclar PEN y USD", async () => {
    const { datos } = await correr(estadoCobranza, { periodo: "2026-01" });
    const t = porMoneda(datos.totalesPorMoneda);
    expect(t.PEN.cargado.cents).toBe(100000);
    expect(t.PEN.pagado.cents).toBe(40000);
    expect(t.PEN.porCobrar.cents).toBe(60000);
    expect(t.USD.cargado.cents).toBe(50000);
    expect(t.USD.porCobrar.cents).toBe(0);
    expect(t.USD.porEstado.PAID).toBe(1);
    expect(datos.total).toBe(2);
  });

  it("pagina los renglones y deja los totales de todos", async () => {
    const { datos } = await correr(estadoCobranza, { periodo: "2026-01", limite: 1 });
    expect(datos.elementos).toHaveLength(1);
    expect(datos.siguienteDesplazamiento).toBe(1);
    expect(datos.totalesPorMoneda).toHaveLength(2);
    const segunda = await correr(estadoCobranza, { periodo: "2026-01", limite: 1, desplazamiento: 1 });
    expect(segunda.datos.siguienteDesplazamiento).toBeNull();
  });

  it("rechaza un periodo invalido y un edificio ajeno responde como inexistente", async () => {
    expect((await correr(estadoCobranza, { periodo: "2026-13" })).respuesta.isError).toBe(true);
    const ajeno = await correr(estadoCobranza, { periodo: "2026-01", edificioId: ids.edificioAjeno });
    const nada = await correr(estadoCobranza, { periodo: "2026-01", edificioId: "no-existe" });
    expect(ajeno.datos).toEqual(nada.datos);
    expect(ajeno.datos.total).toBe(0);
  });
});

describe("listar_cargos", () => {
  it("filtra por periodo, pagina y totaliza por moneda", async () => {
    const todos = await correr(listarCargosHerramienta, { limite: 2 });
    expect(todos.datos.total).toBe(3);
    expect(todos.datos.elementos[0].periodo).toBe("2026-02");
    expect(todos.datos.siguienteDesplazamiento).toBe(2);
    const t = porMoneda(todos.datos.totalesPorMoneda);
    expect(t.PEN.cargado.cents).toBe(200000);
    expect(t.PEN.pagado.cents).toBe(40000);
    expect(t.USD.cargado.cents).toBe(50000);

    const enero = await correr(listarCargosHerramienta, { periodo: "2026-01", contratoId: ids.contratoPen });
    expect(enero.datos.total).toBe(1);
    expect(enero.datos.elementos[0].estado).toBe("OVERDUE");
  });

  it("un contrato ajeno no devuelve cargos", async () => {
    const { datos } = await correr(listarCargosHerramienta, { contratoId: "ajeno" });
    expect(datos.total).toBe(0);
  });
});

describe("listar_pagos", () => {
  it("lista por fecha y totaliza por moneda sin ver pagos ajenos", async () => {
    const { datos } = await correr(listarPagosHerramienta, {});
    expect(datos.total).toBe(2);
    const t = porMoneda(datos.totalesPorMoneda);
    expect(t.PEN.cobrado.cents).toBe(40000);
    expect(t.USD.cobrado.cents).toBe(50000);
    expect(JSON.stringify(datos)).not.toContain("777");
  });

  it("el rango es inclusivo y pagina", async () => {
    const dia10 = await correr(listarPagosHerramienta, { desde: "2026-01-10", hasta: "2026-01-10" });
    expect(dia10.datos.total).toBe(1);
    expect(dia10.datos.elementos[0].metodo).toBe("YAPE");
    const pagina = await correr(listarPagosHerramienta, { limite: 1 });
    expect(pagina.datos.siguienteDesplazamiento).toBe(1);
    expect(pagina.datos.elementos[0].fecha).toBe("2026-01-11");
  });

  it("rechaza fechas invalidas o invertidas", async () => {
    expect((await correr(listarPagosHerramienta, { desde: "ayer" })).respuesta.isError).toBe(true);
    expect((await correr(listarPagosHerramienta, { desde: "2026-02-01", hasta: "2026-01-01" })).respuesta.isError).toBe(true);
  });
});

describe("listar_garantias", () => {
  it("garantia en custodia por moneda", async () => {
    const { datos } = await correr(listarGarantias, {});
    const t = porMoneda(datos.totalesPorMoneda);
    expect(t.PEN.enCustodia.cents).toBe(100000);
    expect(t.PEN.pactada.cents).toBe(100000);
    expect(datos.elementos.find((f: { contratoId: string }) => f.contratoId === ids.contratoPen).enCustodia.cents).toBe(100000);
  });
});

describe("estimado_sunat_mes y resumen_sunat_anual", () => {
  it("estimado separado por moneda con el pago 1683", async () => {
    const { datos } = await correr(estimadoSunatMes, { anio: 2026, mes: 1 });
    const t = porMoneda(datos.porMoneda);
    expect(t.PEN.rentaCobrada.cents).toBe(40000);
    expect(t.PEN.estimado.cents).toBe(2000);
    expect(t.USD.rentaCobrada.cents).toBe(50000);
    expect(datos.sunat.pagos[0].numeroOrden).toBe("ORD-1");
    expect(datos.sunat.comparacionPorMoneda[0].moneda).toBe("PEN");
  });

  it("con edificio no incluye los pagos 1683 del grupo", async () => {
    const { datos } = await correr(estimadoSunatMes, { anio: 2026, mes: 1, edificioId: ids.edificio });
    expect(datos.sunat).toBeUndefined();
    expect(datos.porMoneda[0].porEdificio[0].edificio).toBe("Casa A");
  });

  it("resumen anual por moneda", async () => {
    const { datos } = await correr(resumenSunatAnual, { anio: 2026 });
    const t = porMoneda(datos.porMoneda);
    expect(t.PEN.meses).toHaveLength(12);
    expect(t.PEN.totalAnio.rentaCobrada.cents).toBe(40000);
    expect(t.USD.totalAnio.rentaCobrada.cents).toBe(50000);
  });

  it("rechaza un mes o anio invalido", async () => {
    expect((await correr(estimadoSunatMes, { anio: 2026, mes: 13 })).respuesta.isError).toBe(true);
    expect((await correr(resumenSunatAnual, { anio: 1 })).respuesta.isError).toBe(true);
  });
});

describe("autorizacion", () => {
  it("rechaza a una cuenta no permitida en cada herramienta", async () => {
    noPermitido.activo = true;
    try {
      const todas = [estadoCobranza, listarCargosHerramienta, listarPagosHerramienta, listarGarantias, estimadoSunatMes, resumenSunatAnual];
      for (const def of todas) {
        const { respuesta, datos } = await correr(def, { anio: 2026, mes: 1 });
        expect(respuesta.isError).toBe(true);
        expect(datos).not.toContain("Casa A");
      }
    } finally {
      noPermitido.activo = false;
    }
  });
});

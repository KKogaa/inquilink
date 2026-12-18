import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../auth", () => ({
  requireGrupoMcp: vi.fn(async () => ({ userId: "u", email: null, grupoId: "g1", rol: "OWNER", legado: false })),
}));

const dir = mkdtempSync(join(tmpdir(), "inquilink-mcp-creacion-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;
delete process.env.DATABASE_AUTH_TOKEN;

const { db } = await import("../../db");
const { ejecutarHerramienta } = await import("../registro");
const { crearInquilino, crearContrato, registrarPago1683Herramienta } = await import("../herramientas/creacion");

const ids = { a: "", b: "", ajeno: "", u1: "", u2: "", uB: "", t1: "", tB: "", tAjeno: "", uAjena: "" };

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
  const a = await db.property.create({ data: { name: "Casa A", address: "Calle 1", grupoId: "g1" } });
  const b = await db.property.create({ data: { name: "Casa B", address: "Calle 3", grupoId: "g1" } });
  const ajeno = await db.property.create({ data: { name: "Ajena", address: "Calle 2", grupoId: "g2" } });
  ids.a = a.id;
  ids.b = b.id;
  ids.ajeno = ajeno.id;
  ids.u1 = (await db.unit.create({ data: { propertyId: a.id, label: "101" } })).id;
  ids.u2 = (await db.unit.create({ data: { propertyId: a.id, label: "102" } })).id;
  ids.uB = (await db.unit.create({ data: { propertyId: b.id, label: "B1" } })).id;
  ids.uAjena = (await db.unit.create({ data: { propertyId: ajeno.id, label: "X1" } })).id;
  ids.t1 = (await db.tenant.create({ data: { propertyId: a.id, fullName: "Ana Perez", docNumber: "12345678" } })).id;
  ids.tB = (await db.tenant.create({ data: { propertyId: b.id, fullName: "Beto", docNumber: "22222222" } })).id;
  ids.tAjeno = (await db.tenant.create({ data: { propertyId: ajeno.id, fullName: "Ajeno", docNumber: "99999999" } })).id;
});

type Def = Parameters<typeof ejecutarHerramienta>[0];
const correr = async (def: Def, args: unknown) => {
  const respuesta = await ejecutarHerramienta(def, args, {});
  const texto = respuesta.content[0].text;
  return { respuesta, datos: respuesta.isError ? texto : JSON.parse(texto) };
};

const inquilino = (extra: Record<string, unknown> = {}) => ({
  edificioId: ids.a,
  nombreCompleto: "Luis Soto",
  tipoDocumento: "DNI",
  numeroDocumento: "45678912",
  ...extra,
});

const contrato = (extra: Record<string, unknown> = {}) => ({
  unidadId: ids.u1,
  inquilinoId: ids.t1,
  fechaInicio: "2026-02-01",
  fechaFirma: "2026-01-28",
  alquiler: "1200.00",
  moneda: "PEN",
  diaVencimiento: 5,
  ...extra,
});

describe("crear_inquilino", () => {
  it("sin confirmar solo muestra la vista previa", async () => {
    const { datos } = await correr(crearInquilino, inquilino());
    expect(datos.vistaPrevia.edificio).toBe("Casa A");
    expect(datos.aviso).toContain("Nada se guardo");
    expect(await db.tenant.count({ where: { docNumber: "45678912" } })).toBe(0);
  });

  it("con confirmar crea el inquilino", async () => {
    const { datos } = await correr(crearInquilino, inquilino({ confirmar: true }));
    expect(datos.guardado).toBe(true);
    expect(await db.tenant.count({ where: { docNumber: "45678912", propertyId: ids.a } })).toBe(1);
  });

  it("rechaza documento repetido, DNI invalido y edificio ajeno", async () => {
    expect((await correr(crearInquilino, inquilino({ confirmar: true }))).respuesta.isError).toBe(true);
    expect((await correr(crearInquilino, inquilino({ numeroDocumento: "123" }))).datos).toContain("8 digitos");
    const ajeno = await correr(crearInquilino, inquilino({ edificioId: ids.ajeno, confirmar: true }));
    const inexistente = await correr(crearInquilino, inquilino({ edificioId: "nope", confirmar: true }));
    expect(ajeno.datos).toBe(inexistente.datos);
    expect(await db.tenant.count({ where: { propertyId: ids.ajeno } })).toBe(1);
  });
});

describe("crear_contrato", () => {
  it("sin confirmar resuelve nombres y no guarda", async () => {
    const { datos } = await correr(crearContrato, contrato({ garantia: "1200", garantiaRecibida: true }));
    expect(datos.vistaPrevia).toMatchObject({ edificio: "Casa A", unidad: "101", inquilino: "Ana Perez" });
    expect(datos.vistaPrevia.alquiler.cents).toBe(120000);
    expect(datos.vistaPrevia.garantiaRecibidaALaFirma).toBe(true);
    expect(await db.lease.count()).toBe(0);
  });

  it("con confirmar usa startLease: garantia a custodia y adelanto como pago", async () => {
    const { datos } = await correr(
      crearContrato,
      contrato({ garantia: "1200", adelanto: "1200", garantiaRecibida: true, adelantoPagado: true, confirmar: true }),
    );
    expect(datos.guardado).toBe(true);
    const id = datos.contratoId as string;
    const movimientos = await db.depositMovement.findMany({ where: { leaseId: id } });
    expect(movimientos).toHaveLength(1);
    expect(movimientos[0]).toMatchObject({ type: "RECEIVED", amountCents: 120000 });
    const pagos = await db.payment.findMany({ where: { leaseId: id } });
    expect(pagos).toHaveLength(1);
    const cargo = await db.charge.findFirstOrThrow({ where: { id: pagos[0].chargeId! } });
    expect(pagos[0].amountCents).toBe(120000);
    expect(cargo).toMatchObject({ periodYear: 2026, periodMonth: 2, type: "RENT" });
  });

  it("rechaza unidad e inquilino de edificios distintos", async () => {
    const { respuesta, datos } = await correr(crearContrato, contrato({ unidadId: ids.uB, confirmar: true }));
    expect(respuesta.isError).toBe(true);
    expect(datos).toMatch(/edificio/i);
  });

  it("rechaza contrato solapado", async () => {
    const { respuesta } = await correr(crearContrato, contrato({ confirmar: true }));
    expect(respuesta.isError).toBe(true);
    expect(await db.lease.count()).toBe(1);
  });

  it("un id ajeno responde como uno inexistente", async () => {
    const ajeno = await correr(crearContrato, contrato({ unidadId: ids.uAjena }));
    const falso = await correr(crearContrato, contrato({ unidadId: "nope" }));
    expect(ajeno.datos).toBe(falso.datos);
    const tAjeno = await correr(crearContrato, contrato({ inquilinoId: ids.tAjeno }));
    const tFalso = await correr(crearContrato, contrato({ inquilinoId: "nope" }));
    expect(tAjeno.datos).toBe(tFalso.datos);
  });

  it("rechaza montos y fechas invalidos sin tocar la base", async () => {
    for (const extra of [{ alquiler: "abc" }, { alquiler: "12.345" }, { moneda: "EUR" }, { fechaInicio: "2026-13-01" }, { fechaFin: "2026-01-01" }]) {
      expect((await correr(crearContrato, contrato({ unidadId: ids.u2, ...extra, confirmar: true }))).respuesta.isError).toBe(true);
    }
    expect(await db.lease.count({ where: { unitId: ids.u2 } })).toBe(0);
  });

  it("exige monto si marca la garantia como recibida", async () => {
    const { respuesta } = await correr(crearContrato, contrato({ unidadId: ids.u2, garantiaRecibida: true }));
    expect(respuesta.isError).toBe(true);
  });
});

describe("registrar_pago_1683", () => {
  const pago = (extra: Record<string, unknown> = {}) => ({
    periodo: "2026-01",
    moneda: "PEN",
    monto: "85.00",
    fechaPago: "2026-02-10",
    numeroOrden: "ORD-1",
    ...extra,
  });

  it("sin confirmar no guarda; con confirmar crea", async () => {
    const { datos } = await correr(registrarPago1683Herramienta, pago({ edificioId: ids.a }));
    expect(datos.vistaPrevia.edificio).toBe("Casa A");
    expect(await db.sunatPago.count()).toBe(0);
    const ok = await correr(registrarPago1683Herramienta, pago({ confirmar: true }));
    expect(ok.datos.guardado).toBe(true);
    expect(await db.sunatPago.findMany({ select: { grupoId: true, amountCents: true } })).toEqual([
      { grupoId: "g1", amountCents: 8500 },
    ]);
  });

  it("rechaza datos invalidos y edificio ajeno", async () => {
    for (const extra of [{ monto: "0" }, { monto: "abc" }, { periodo: "2026-13" }, { numeroOrden: " " }, { moneda: "EUR" }]) {
      expect((await correr(registrarPago1683Herramienta, pago({ ...extra, confirmar: true }))).respuesta.isError).toBe(true);
    }
    const ajeno = await correr(registrarPago1683Herramienta, pago({ edificioId: ids.ajeno, confirmar: true }));
    expect(ajeno.respuesta.isError).toBe(true);
    expect(await db.sunatPago.count()).toBe(1);
  });
});

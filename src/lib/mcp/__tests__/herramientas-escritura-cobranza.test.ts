import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../auth", () => ({
  requireGrupoMcp: vi.fn(async () => ({ userId: "u", email: null, grupoId: "g1", rol: "OWNER", legado: false })),
}));

const dir = mkdtempSync(join(tmpdir(), "inquilink-mcp-escritura-cobranza-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;
delete process.env.DATABASE_AUTH_TOKEN;

const { db } = await import("../../db");
const { ejecutarHerramienta } = await import("../registro");
const { HERRAMIENTAS } = await import("../herramientas");
const { registrarPago, registrarMovimientoGarantia, registrarSalida, generarCargos } = await import(
  "../herramientas/escritura-cobranza"
);

const ids = { pen: "", usd: "", ajeno: "", edificio: "" };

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
  const otro = await db.property.create({ data: { name: "Ajena", address: "Calle 2", grupoId: "g2" } });
  ids.edificio = edificio.id;
  const u1 = await db.unit.create({ data: { propertyId: edificio.id, label: "101" } });
  const u2 = await db.unit.create({ data: { propertyId: edificio.id, label: "102" } });
  const uAjena = await db.unit.create({ data: { propertyId: otro.id, label: "X1" } });
  const t1 = await db.tenant.create({ data: { propertyId: edificio.id, fullName: "Ana Perez", docNumber: "12345678" } });
  const tAjeno = await db.tenant.create({ data: { propertyId: otro.id, fullName: "Ajeno", docNumber: "99999999" } });
  const pen = await db.lease.create({
    data: { unitId: u1.id, tenantId: t1.id, startDate: new Date("2026-01-01"), rentCents: 100000, currency: "PEN", status: "ACTIVE" },
  });
  const usd = await db.lease.create({
    data: { unitId: u2.id, tenantId: t1.id, startDate: new Date("2026-01-01"), rentCents: 50000, currency: "USD", status: "ACTIVE" },
  });
  const ajeno = await db.lease.create({
    data: { unitId: uAjena.id, tenantId: tAjeno.id, startDate: new Date("2026-01-01"), rentCents: 1, currency: "PEN", status: "ACTIVE" },
  });
  ids.pen = pen.id;
  ids.usd = usd.id;
  ids.ajeno = ajeno.id;
  await db.charge.create({
    data: { leaseId: pen.id, periodYear: 2026, periodMonth: 1, dueDate: new Date("2026-01-05"), amountCents: 100000, currency: "PEN" },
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

const pago = (extra: Record<string, unknown> = {}) => ({
  contratoId: ids.pen,
  periodo: "2026-01",
  fechaPago: "2026-01-03",
  monto: "1000.50",
  moneda: "PEN",
  metodo: "YAPE",
  ...extra,
});

describe("registro de herramientas de escritura", () => {
  it("no hay herramientas de borrado y las destructivas estan marcadas", () => {
    expect(HERRAMIENTAS.filter((h) => /eliminar|borrar|quitar/.test(h.nombre))).toEqual([]);
    const anot = (n: string) => HERRAMIENTAS.find((h) => h.nombre === n)!.anotaciones;
    expect(anot("registrar_movimiento_garantia").destructiveHint).toBe(true);
    expect(anot("registrar_salida").destructiveHint).toBe(true);
    expect(anot("registrar_pago").destructiveHint).toBe(false);
    expect(anot("registrar_pago").readOnlyHint).toBe(false);
  });
});

describe("registrar_pago", () => {
  it("sin confirmar devuelve la vista previa y no guarda", async () => {
    const { datos } = await correr(registrarPago, pago());
    expect(datos.vistaPrevia.monto.cents).toBe(100050);
    expect(datos.vistaPrevia.contrato.inquilino).toBe("Ana Perez");
    expect(datos.vistaPrevia.imputadoACargoExistente).toBe(true);
    expect(datos.aviso).toContain("Nada se guardo");
    expect(await db.payment.count()).toBe(0);
  });

  it("con confirmar guarda el pago en centimos contra el cargo", async () => {
    const { datos } = await correr(registrarPago, pago({ confirmar: true }));
    expect(datos.guardado).toBe(true);
    const guardado = await db.payment.findFirstOrThrow();
    expect(guardado.amountCents).toBe(100050);
    expect(guardado.chargeId).not.toBeNull();
    expect(guardado.method).toBe("YAPE");
  });

  it.each([
    ["monto abc", { monto: "abc" }],
    ["monto con 3 decimales", { monto: "12.345" }],
    ["monto negativo", { monto: "-5" }],
    ["moneda EUR", { moneda: "EUR" }],
    ["periodo 2026-13", { periodo: "2026-13" }],
    ["fecha invalida", { fechaPago: "03/01/2026" }],
  ])("rechaza %s sin guardar", async (_nombre, extra) => {
    const antes = await db.payment.count();
    const { respuesta } = await correr(registrarPago, pago({ ...extra, confirmar: true }));
    expect(respuesta.isError).toBe(true);
    expect(await db.payment.count()).toBe(antes);
  });

  it("USD contra un cargo PEN da el mismo error que la web", async () => {
    const { respuesta, datos } = await correr(registrarPago, pago({ moneda: "USD", confirmar: true }));
    expect(respuesta.isError).toBe(true);
    expect(datos).toBe("El cargo de ese mes esta en PEN: registra el pago en esa moneda");
  });

  it("un contrato ajeno responde como uno inexistente", async () => {
    const ajeno = await correr(registrarPago, pago({ contratoId: ids.ajeno, confirmar: true }));
    const inexistente = await correr(registrarPago, pago({ contratoId: "no-existe", confirmar: true }));
    expect(ajeno.respuesta.isError).toBe(true);
    expect(ajeno.datos).toBe(inexistente.datos);
    expect(await db.payment.count({ where: { leaseId: ids.ajeno } })).toBe(0);
  });
});

describe("registrar_movimiento_garantia", () => {
  const mov = (extra: Record<string, unknown> = {}) => ({
    contratoId: ids.pen,
    tipo: "REFUNDED",
    fecha: "2026-06-01",
    monto: "400",
    metodo: "TRANSFER",
    ...extra,
  });

  it("sin confirmar no guarda", async () => {
    const { datos } = await correr(registrarMovimientoGarantia, mov());
    expect(datos.vistaPrevia.monto.moneda).toBe("PEN");
    expect(datos.vistaPrevia.contrato.garantiaEnCustodia.cents).toBe(100000);
    expect(await db.depositMovement.count({ where: { type: "REFUNDED" } })).toBe(0);
  });

  it("rechaza devolver mas de lo que hay en custodia", async () => {
    const { respuesta, datos } = await correr(registrarMovimientoGarantia, mov({ monto: "1000.01", confirmar: true }));
    expect(respuesta.isError).toBe(true);
    expect(datos).toBe("Solo hay 1000.00 PEN en custodia");
    expect(await db.depositMovement.count({ where: { type: "REFUNDED" } })).toBe(0);
  });

  it("rechaza monto cero", async () => {
    const { respuesta } = await correr(registrarMovimientoGarantia, mov({ monto: "0", confirmar: true }));
    expect(respuesta.isError).toBe(true);
  });

  it("con confirmar guarda en la moneda del contrato", async () => {
    await correr(registrarMovimientoGarantia, mov({ confirmar: true, motivo: "Devolucion" }));
    const guardado = await db.depositMovement.findFirstOrThrow({ where: { type: "REFUNDED" } });
    expect(guardado.amountCents).toBe(40000);
    expect(guardado.currency).toBe("PEN");
    expect(guardado.reason).toBe("Devolucion");
  });
});

describe("registrar_salida", () => {
  it("sin confirmar no cambia el contrato; con confirmar lo termina", async () => {
    const args = { contratoId: ids.usd, fechaSalida: "2026-07-31", fechaPreaviso: "2026-06-30" };
    const previa = await correr(registrarSalida, args);
    expect(previa.datos.vistaPrevia.estadoResultante).toBe("ENDED");
    expect((await db.lease.findUniqueOrThrow({ where: { id: ids.usd } })).status).toBe("ACTIVE");

    await correr(registrarSalida, { ...args, confirmar: true });
    const contrato = await db.lease.findUniqueOrThrow({ where: { id: ids.usd } });
    expect(contrato.status).toBe("ENDED");
    expect(contrato.movedOutAt?.toISOString().slice(0, 10)).toBe("2026-07-31");
    expect(contrato.endDate?.toISOString().slice(0, 10)).toBe("2026-07-31");
  });

  it("un contrato ajeno no se toca", async () => {
    const { respuesta } = await correr(registrarSalida, { contratoId: ids.ajeno, fechaSalida: "2026-07-31", confirmar: true });
    expect(respuesta.isError).toBe(true);
    expect((await db.lease.findUniqueOrThrow({ where: { id: ids.ajeno } })).status).toBe("ACTIVE");
  });
});

describe("generar_cargos", () => {
  it("cuenta en la vista previa y es idempotente al confirmar", async () => {
    const previa = await correr(generarCargos, { periodo: "2026-03" });
    // El contrato USD ya termino en el bloque anterior y el del otro grupo no cuenta.
    expect(previa.datos.vistaPrevia.cargosPorGenerar).toBe(1);
    expect(await db.charge.count({ where: { periodMonth: 3 } })).toBe(0);

    const primera = await correr(generarCargos, { periodo: "2026-03", edificioId: ids.edificio, confirmar: true });
    expect(primera.datos.cargosGenerados).toBe(1);
    const segunda = await correr(generarCargos, { periodo: "2026-03", edificioId: ids.edificio, confirmar: true });
    expect(segunda.datos.cargosGenerados).toBe(0);
  });

  it("rechaza un periodo invalido", async () => {
    const { respuesta } = await correr(generarCargos, { periodo: "2026-13", confirmar: true });
    expect(respuesta.isError).toBe(true);
  });
});

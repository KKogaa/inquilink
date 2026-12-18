import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import type { ContextoGrupo } from "../grupo";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ requireGrupo: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const carpeta = mkdtempSync(join(tmpdir(), "inquilink-"));
vi.stubEnv("DATABASE_URL", `file:${join(carpeta, "test.db")}`);
let ctx: ContextoGrupo;
const { requireGrupo } = await import("@/lib/auth");
const { db } = await import("@/lib/db");
const { deletePago1683, savePago1683 } = await import("@/app/sunat/pago-actions");
const {
  compararConEstimado,
  diasParaVencer,
  estadoMes1683,
  estadoSinPago,
  estadoTarjeta,
  getPagos1683,
  periodoAPagar,
} = await import("@/lib/sunat-pago");
const { reemplazarVencimientos } = await import("@/lib/sunat-vencimiento");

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
  vi.mocked(requireGrupo).mockResolvedValue(ctx);
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(carpeta, { recursive: true, force: true });
});

const VALIDO = {
  periodo: "2027-01",
  currency: "PEN",
  amountCents: "120.50",
  paidAt: "2027-02-10",
  numeroOrden: "000123",
};

function formulario(campos: Record<string, string>): FormData {
  const formData = new FormData();
  Object.entries(campos).forEach(([nombre, valor]) => formData.set(nombre, valor));
  return formData;
}

describe("estado sin pago", () => {
  const vence = new Date("2027-02-18");

  it("es pendiente hasta el dia del vencimiento en Lima y vencido despues", () => {
    expect(estadoSinPago(vence, new Date("2027-02-19T04:00:00Z"))).toBe("pendiente");
    expect(estadoSinPago(vence, new Date("2027-02-19T05:00:00Z"))).toBe("vencido");
  });

  it("es sin fecha si el periodo no tiene vencimiento", () => {
    expect(estadoSinPago(null, new Date("2027-02-19T05:00:00Z"))).toBe("sin fecha");
  });
});

describe("tarjeta mensual", () => {
  it("muestra el mes cuyo 1683 vence: el anterior en Lima", () => {
    expect(periodoAPagar(new Date("2026-12-10T15:00:00Z"))).toEqual({ year: 2026, month: 11 });
    expect(periodoAPagar(new Date("2027-01-01T04:00:00Z"))).toEqual({ year: 2026, month: 11 });
    expect(periodoAPagar(new Date("2027-01-01T05:00:00Z"))).toEqual({ year: 2026, month: 12 });
  });

  it("cuenta los dias hasta el vencimiento con la fecha de Lima", () => {
    const vence = new Date("2026-12-18");
    expect(diasParaVencer(vence, new Date("2026-12-10T15:00:00Z"))).toBe(8);
    expect(diasParaVencer(vence, new Date("2026-12-19T15:00:00Z"))).toBe(-1);
  });

  it("distingue pendiente, parcial y pagado", () => {
    const pago = (amountCents: number) => ({ amountCents, paidAt: new Date("2026-12-12") });
    expect(estadoTarjeta(125_000, [])).toEqual({ tipo: "pendiente" });
    expect(estadoTarjeta(125_000, [pago(100_000)])).toEqual({ tipo: "parcial", pagadoCents: 100_000 });
    expect(estadoTarjeta(125_000, [pago(100_000), pago(25_000)])).toEqual({
      tipo: "pagado",
      fecha: new Date("2026-12-12"),
    });
  });
});

describe("comparacion con el estimado", () => {
  it("suma lo pagado por moneda y da la diferencia sin mezclar PEN y USD", () => {
    const pagos = [
      { currency: "USD", amountCents: 500 },
      { currency: "PEN", amountCents: 10_000 },
      { currency: "PEN", amountCents: 2_000 },
    ];

    expect(compararConEstimado(pagos, [{ currency: "PEN", estimadoCents: 15_000 }])).toEqual([
      { currency: "PEN", pagadoCents: 12_000, estimadoCents: 15_000, diferenciaCents: -3_000 },
      { currency: "USD", pagadoCents: 500, estimadoCents: 0, diferenciaCents: 500 },
    ]);
  });
});

describe("pago del 1683", () => {
  it("registrar, editar y eliminar actualizan el estado del mes", async () => {
    await reemplazarVencimientos(ctx, 2027, [{ month: 1, dueDate: new Date("2027-02-18") }]);
    const despues = new Date("2027-03-01T12:00:00Z");

    expect(await savePago1683(null, formulario(VALIDO))).toEqual({ ok: true });
    expect(await estadoMes1683(ctx, 2027, 1, despues)).toBe("pagado");
    const [pago] = await getPagos1683(ctx, 2027, 1);
    expect(pago).toMatchObject({ currency: "PEN", amountCents: 12050, numeroOrden: "000123" });

    await savePago1683(null, formulario({ ...VALIDO, id: pago.id, periodo: "2027-02" }));
    expect(await estadoMes1683(ctx, 2027, 1, despues)).toBe("vencido");
    expect(await estadoMes1683(ctx, 2027, 2, despues)).toBe("pagado");

    await deletePago1683(formulario({ id: pago.id }));
    expect(await estadoMes1683(ctx, 2027, 2, despues)).toBe("sin fecha");
  });

  it.each([
    { campo: "numeroOrden", valor: "  ", error: /numero de orden/ },
    { campo: "amountCents", valor: "0", error: /mayor que cero/ },
    { campo: "amountCents", valor: "-5", error: /mayor que cero/ },
  ])("rechaza $campo = '$valor' sin guardar", async ({ campo, valor, error }) => {
    const resultado = await savePago1683(null, formulario({ ...VALIDO, [campo]: valor }));

    expect(resultado).toMatchObject({ ok: false, error: expect.stringMatching(error) });
    expect(await getPagos1683(ctx, 2027, 1)).toEqual([]);
  });
});

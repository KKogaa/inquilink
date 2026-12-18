import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { renderToStaticMarkup } from "react-dom/server";
import type { ContextoGrupo } from "../grupo";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const carpeta = mkdtempSync(join(tmpdir(), "inquilink-"));
vi.stubEnv("DATABASE_URL", `file:${join(carpeta, "test.db")}`);
let ctx: ContextoGrupo;
const { db } = await import("@/lib/db");
const { registrarPago1683 } = await import("@/lib/sunat-pago");
const { getAviso1683 } = await import("@/lib/sunat-aviso");
const { reemplazarVencimientos } = await import("@/lib/sunat-vencimiento");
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
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(carpeta, { recursive: true, force: true });
});

const enLima = (dia: string) => new Date(`${dia}T17:00:00Z`);

describe("aviso del 1683 en el tablero", () => {
  const enero = { year: 2027, month: 1 };
  const dueDate = new Date("2027-02-18");

  beforeAll(() => reemplazarVencimientos(ctx, 2027, [{ month: 1, dueDate }]));

  it("avisa desde 5 dias antes hasta el dia del vencimiento", async () => {
    expect(await getAviso1683(ctx, enLima("2027-02-12"))).toBeNull();
    const porVencer = { tipo: "por vencer", period: enero, dueDate };
    expect(await getAviso1683(ctx, enLima("2027-02-13"))).toEqual(porVencer);
    expect(await getAviso1683(ctx, enLima("2027-02-18"))).toEqual(porVencer);
  });

  it("dice vencido pasada la fecha, segun el dia de Lima", async () => {
    expect(await getAviso1683(ctx, new Date("2027-02-19T04:00:00Z"))).toMatchObject({ tipo: "por vencer" });
    expect(await getAviso1683(ctx, new Date("2027-02-19T05:00:00Z"))).toEqual({
      tipo: "vencido",
      period: enero,
      dueDate,
    });
  });

  it("toma el mes anterior segun Lima, tambien al cambiar de anio", async () => {
    expect(await getAviso1683(ctx, new Date("2027-02-01T04:00:00Z"))).toEqual({
      tipo: "sin fecha",
      period: { year: 2026, month: 12 },
    });
  });

  it("pide configurar el calendario si el mes no tiene fecha", async () => {
    expect(await getAviso1683(ctx, enLima("2027-03-10"))).toEqual({
      tipo: "sin fecha",
      period: { year: 2027, month: 2 },
    });
  });

  it("el banner muestra el texto y el enlace de cada caso", async () => {
    const abrir = async (dia: string) => {
      vi.setSystemTime(enLima(dia));
      const aviso = await Aviso1683({ ctx });
      return aviso ? renderToStaticMarkup(aviso) : "";
    };
    vi.useFakeTimers({ toFake: ["Date"] });

    const porVencer = await abrir("2027-02-15");
    expect(porVencer).toContain("vence el");
    expect(porVencer).toContain('href="/sunat?periodo=2027-01"');
    expect(await abrir("2027-02-20")).toContain("esta vencido");
    expect(await abrir("2027-03-10")).toContain('href="/sunat/configuracion?anio=2027"');
    expect(await abrir("2027-01-10")).toContain('href="/sunat/configuracion?anio=2026"');

    vi.useRealTimers();
  });

  it("no avisa si el pago ya esta registrado, con o sin fecha", async () => {
    for (const month of [1, 2]) {
      await registrarPago1683(ctx, {
        periodo: { year: 2027, month },
        currency: "PEN",
        amountCents: 100,
        paidAt: new Date("2027-02-10"),
        numeroOrden: "1",
      });
    }

    expect(await getAviso1683(ctx, enLima("2027-02-25"))).toBeNull();
    expect(await getAviso1683(ctx, enLima("2027-03-10"))).toBeNull();
  });
});

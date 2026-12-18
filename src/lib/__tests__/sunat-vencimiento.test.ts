import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MESES_DEL_ANIO } from "../sunat-calendario";

vi.mock("@/lib/auth", () => ({ requireOwner: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const carpeta = mkdtempSync(join(tmpdir(), "inquilink-"));
vi.stubEnv("DATABASE_URL", `file:${join(carpeta, "test.db")}`);
const { saveVencimientos } = await import("@/app/sunat/configuracion/actions");
const { fechaVencimiento1683, guardarRuc } = await import("@/lib/sunat-vencimiento");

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
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(carpeta, { recursive: true, force: true });
});

function formulario(campos: Record<string, string>): FormData {
  const formData = new FormData();
  MESES_DEL_ANIO.forEach((mes) => formData.set(`mes-${mes}`, ""));
  Object.entries(campos).forEach(([nombre, valor]) => formData.set(nombre, valor));
  return formData;
}

describe("vencimientos del 1683", () => {
  it("guarda las fechas del formulario y borra la que se deja vacia", async () => {
    const resultado = await saveVencimientos(
      null,
      formulario({ anio: "2027", "mes-1": "2027-02-18", "mes-2": "2027-03-18" }),
    );
    expect(resultado).toEqual({ ok: true });
    expect(await fechaVencimiento1683(2027, 1)).toEqual(new Date("2027-02-18"));

    await saveVencimientos(null, formulario({ anio: "2027", "mes-1": "2027-02-19", "mes-2": "" }));
    expect(await fechaVencimiento1683(2027, 1)).toEqual(new Date("2027-02-19"));
    expect(await fechaVencimiento1683(2027, 2)).toBeNull();
  });
});

describe("fechaVencimiento1683 con RUC", () => {
  it("sin RUC ni fecha manual es null", async () => {
    expect(await fechaVencimiento1683(2026, 11)).toBeNull();
  });

  it("deriva la fecha del cronograma y la fecha manual gana", async () => {
    await guardarRuc("20600000000");
    expect(await fechaVencimiento1683(2026, 11)).toEqual(new Date("2026-12-17"));
    expect(await fechaVencimiento1683(2027, 3)).toBeNull();

    await saveVencimientos(null, formulario({ anio: "2026", "mes-11": "2026-12-19" }));
    expect(await fechaVencimiento1683(2026, 11)).toEqual(new Date("2026-12-19"));
  });
});

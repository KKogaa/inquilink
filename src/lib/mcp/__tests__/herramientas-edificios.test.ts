import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../auth", () => ({
  requireGrupoMcp: vi
    .fn()
    .mockResolvedValue({ userId: "u", email: null, grupoId: "g1", rol: "OWNER", legado: false }),
}));

const dir = mkdtempSync(join(tmpdir(), "inquilink-mcp-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;
delete process.env.DATABASE_AUTH_TOKEN;

const { db } = await import("../../db");
const { ejecutarHerramienta } = await import("../registro");
const { listarEdificios } = await import("../herramientas/edificios");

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
  await db.grupo.create({ data: { id: "g1", nombre: "Grupo de prueba" } });
  for (const nombre of ["Casa C", "Casa A", "Casa B"]) {
    await db.property.create({ data: { name: nombre, address: "Calle " + nombre, grupoId: "g1" } });
  }
});

const correr = async (args: unknown) => {
  const respuesta = await ejecutarHerramienta(listarEdificios, args, {});
  const texto = respuesta.content[0].text;
  return { respuesta, datos: respuesta.isError ? texto : JSON.parse(texto) };
};

describe("listar_edificios", () => {
  it("pagina por nombre e indica el siguiente desplazamiento", async () => {
    const { datos } = await correr({ limite: 2 });
    expect(datos.total).toBe(3);
    expect(datos.elementos.map((e: { nombre: string }) => e.nombre)).toEqual(["Casa A", "Casa B"]);
    expect(datos.siguienteDesplazamiento).toBe(2);

    const { datos: ultima } = await correr({ limite: 2, desplazamiento: 2 });
    expect(ultima.elementos).toHaveLength(1);
    expect(ultima.siguienteDesplazamiento).toBeNull();
  });

  it("rechaza un limite sobre el maximo", async () => {
    const { respuesta } = await correr({ limite: 500 });
    expect(respuesta.isError).toBe(true);
    expect(respuesta.content[0].text).toContain("limite maximo");
  });
});

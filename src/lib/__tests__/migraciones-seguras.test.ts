import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ULTIMA_MIGRACION_ANTIGUA = "20261217191752_pago_periodo";

/** Sin comentarios: el texto de un comentario no ejecuta nada. */
const sinComentarios = (sql: string) => sql.replace(/--[^\n]*/g, "");

/** Tablas que algun modelo referencia con @relation(fields: ...): borrarlas dispara ON DELETE CASCADE. */
function tablasReferenciadas(): Set<string> {
  const esquema = readFileSync("prisma/schema.prisma", "utf8");
  const relaciones = [...esquema.matchAll(/^\s*\w+\s+(\w+)\??\s+@relation\(.*fields:/gm)];
  return new Set(relaciones.map((r) => r[1]));
}

function tablasBorradas(sql: string): string[] {
  return [...sinComentarios(sql).matchAll(/DROP TABLE\s+(?:IF EXISTS\s+)?"?(\w+)"?/gi)].map((m) => m[1]);
}

describe("migraciones seguras para Turso", () => {
  it("las migraciones nuevas no hacen DROP TABLE de una tabla referenciada", () => {
    const referenciadas = tablasReferenciadas();
    expect(referenciadas.has("Property")).toBe(true);

    const nuevas = readdirSync("prisma/migrations", { withFileTypes: true })
      .filter((entrada) => entrada.isDirectory() && entrada.name > ULTIMA_MIGRACION_ANTIGUA)
      .map((entrada) => entrada.name);
    expect(nuevas.length).toBeGreaterThan(0);

    const prohibidas = nuevas.flatMap((nombre) =>
      tablasBorradas(readFileSync(join("prisma/migrations", nombre, "migration.sql"), "utf8"))
        .filter((tabla) => referenciadas.has(tabla))
        .map((tabla) => `${nombre}: DROP TABLE "${tabla}"`),
    );
    expect(prohibidas).toEqual([]);
  });
});

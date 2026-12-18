import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ULTIMA_MIGRACION_ANTIGUA = "20261217191752_pago_periodo";

/** Sin comentarios: el texto de un comentario no ejecuta nada. */
const sinComentarios = (sql: string) => sql.replace(/--[^\n]*/g, "");

/** Tablas que algun modelo referencia con @relation(fields: ...): borrarlas dispara ON DELETE CASCADE. */
function tablasReferenciadas(): Set<string> {
  const esquema = readFileSync("prisma/schema.prisma", "utf8");
  const referenciadas = new Set<string>();
  for (const modelo of esquema.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
    for (const linea of modelo[2].split("\n")) {
      const relacion = linea.match(/^\s*\w+\s+(\w+)\??\s+@relation\(.*fields:/);
      if (relacion) referenciadas.add(relacion[1]);
    }
  }
  return referenciadas;
}

describe("migraciones seguras para Turso", () => {
  it("las migraciones nuevas no hacen DROP TABLE de una tabla referenciada", () => {
    const referenciadas = tablasReferenciadas();
    expect(referenciadas.has("Property")).toBe(true);

    const nuevas = readdirSync("prisma/migrations", { withFileTypes: true })
      .filter((entrada) => entrada.isDirectory() && entrada.name > ULTIMA_MIGRACION_ANTIGUA)
      .map((entrada) => entrada.name);
    expect(nuevas.length).toBeGreaterThan(0);

    const prohibidas: string[] = [];
    for (const nombre of nuevas) {
      const sql = sinComentarios(readFileSync(join("prisma/migrations", nombre, "migration.sql"), "utf8"));
      for (const drop of sql.matchAll(/DROP TABLE\s+(?:IF EXISTS\s+)?"?(\w+)"?/gi)) {
        if (referenciadas.has(drop[1])) prohibidas.push(`${nombre}: DROP TABLE "${drop[1]}"`);
      }
    }
    expect(prohibidas).toEqual([]);
  });
});

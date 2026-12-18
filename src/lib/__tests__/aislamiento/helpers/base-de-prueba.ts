import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { vi } from "vitest";

/**
 * Base SQLite temporal con todas las migraciones aplicadas. Fija DATABASE_URL, asi que hay
 * que llamarla antes de importar `@/lib/db` (con `await import`).
 */
export async function crearBaseDePrueba(): Promise<{ url: string; cerrar(): Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), "inquilink-"));
  const url = `file:${join(dir, "test.db")}`;

  const migraciones = "prisma/migrations";
  const nombres = readdirSync(migraciones, { withFileTypes: true })
    .filter((entrada) => entrada.isDirectory())
    .map((entrada) => entrada.name)
    .sort();
  const cliente = createClient({ url });
  await cliente.executeMultiple(
    nombres.map((nombre) => readFileSync(join(migraciones, nombre, "migration.sql"), "utf8")).join("\n"),
  );
  cliente.close();

  vi.stubEnv("DATABASE_URL", url);
  return {
    url,
    async cerrar() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

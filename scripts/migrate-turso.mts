// Aplica a Turso las migraciones de prisma/migrations que falten.
// `prisma migrate deploy` no habla con Turso, asi que llevamos el registro en una tabla propia.
// Corre en el build de produccion de Vercel (ver package.json "vercel-build").
import "dotenv/config";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@libsql/client";

const url = process.env.DATABASE_URL;
if (!url?.startsWith("libsql://")) {
  console.log("DATABASE_URL no apunta a Turso; no hay migraciones remotas que aplicar.");
  process.exit(0);
}

const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });
const dir = join(process.cwd(), "prisma", "migrations");

await client.execute(
  "CREATE TABLE IF NOT EXISTS _turso_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
);
const aplicadas = new Set(
  (await client.execute("SELECT name FROM _turso_migrations")).rows.map((r) => String(r.name)),
);

const pendientes = readdirSync(dir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !aplicadas.has(e.name))
  .map((e) => e.name)
  .sort();

for (const name of pendientes) {
  const sql = readFileSync(join(dir, name, "migration.sql"), "utf8");
  // executeMultiple no es transaccional; envolvemos la migracion y su registro en una sola transaccion.
  await client.executeMultiple(
    `BEGIN;\n${sql}\nINSERT INTO _turso_migrations (name, applied_at) VALUES ('${name}', datetime('now'));\nCOMMIT;`,
  );
  console.log(`Migracion aplicada: ${name}`);
}

console.log(pendientes.length ? `${pendientes.length} migracion(es) aplicada(s).` : "Base al dia.");
client.close();

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { describe, expect, it } from "vitest";
import { CASOS_AISLAMIENTO } from "./helpers/casos";
import {
  funcionesDelArchivo,
  importaDb,
  listarArchivos,
  parsear,
  primerParametroEsContexto,
} from "./helpers/analisis";
import pendientes85 from "./pendientes/85.json";
import pendientes86 from "./pendientes/86.json";

/** Los unicos archivos que pueden importar el cliente de base de datos. */
const esArchivoDeDatos = (ruta: string) =>
  /^src\/lib\/[^/]+\.ts$/.test(ruta) || ruta === "prisma/seed.ts" || /^scripts\/[^/]+\.mts$/.test(ruta);

/** Funciones que tocan la base sin recibir un contexto de grupo, con la razon. */
const EXENTAS: Record<string, string> = {
  "grupo.ts#resolverGrupo": "crea el grupo de la cuenta: aun no hay contexto del que partir",
};

const PENDIENTES = new Set([...pendientes85, ...pendientes86]);

const clave = (ruta: string, nombre: string) => `${basename(ruta)}#${nombre}`;

const archivosFuente = [
  ...listarArchivos("src", /\.(ts|tsx)$/),
  ...listarArchivos("prisma", /\.ts$/).filter((r) => !r.includes("/migrations/")),
  ...listarArchivos("scripts", /\.mts$/),
];

const funcionesConDb = archivosFuente
  .filter((r) => esArchivoDeDatos(r) && r !== "src/lib/db.ts")
  .flatMap((r) => funcionesDelArchivo(r).filter((f) => f.usa.has("db") || f.usa.has("tx")))
  .filter((f) => f.archivo.startsWith("src/lib/"));

describe("aislamiento por grupo: reglas estaticas", () => {
  it("solo la capa de datos importa el cliente de base de datos", () => {
    const fugas = archivosFuente.filter((r) => importaDb(parsear(r)) && !esArchivoDeDatos(r) && r !== "src/lib/db.ts");
    expect(fugas).toEqual([]);
  });

  it("toda funcion exportada que usa db recibe ContextoGrupo primero", () => {
    const sin = funcionesConDb
      .filter((f) => !primerParametroEsContexto(f))
      .map((f) => clave(f.archivo, f.nombre))
      .filter((k) => !(k in EXENTAS) && !PENDIENTES.has(k));
    expect(sin).toEqual([]);
  });

  it("toda funcion con contexto tiene un caso en la matriz", () => {
    const sin = funcionesConDb
      .filter((f) => primerParametroEsContexto(f))
      .map((f) => clave(f.archivo, f.nombre))
      .filter((k) => !(k in CASOS_AISLAMIENTO));
    expect(sin).toEqual([]);
  });

  it("la matriz no tiene casos de funciones que ya no existen", () => {
    const existentes = new Set(funcionesConDb.map((f) => clave(f.archivo, f.nombre)));
    expect(Object.keys(CASOS_AISLAMIENTO).filter((k) => !existentes.has(k))).toEqual([]);
  });

  it("las listas de pendientes no tienen entradas vencidas", () => {
    const sinContexto = new Set(
      funcionesConDb.filter((f) => !primerParametroEsContexto(f)).map((f) => clave(f.archivo, f.nombre)),
    );
    expect([...PENDIENTES].filter((k) => !sinContexto.has(k))).toEqual([]);
  });

  it("las listas 85 y 86 no se solapan", () => {
    expect(pendientes85.filter((k) => (pendientes86 as string[]).includes(k))).toEqual([]);
  });

  const SIN_SESION = [/\/sign-(in|up)\//, /\.well-known/, /^src\/app\/mcp\//];
  const llamaAlGuardia = (llama: Set<string>) => llama.has("requireGrupo") || llama.has("contextoOAcceso");

  it("cada pagina y ruta empieza por requireGrupo", () => {
    const sin = archivosFuente
      .filter((r) => /^src\/app\/.*(page\.tsx|route\.ts)$/.test(r) && !SIN_SESION.some((p) => p.test(r)))
      .filter((r) => {
        const exportadas = funcionesDelArchivo(r);
        return !exportadas.some((f) => llamaAlGuardia(f.llama));
      });
    expect(sin).toEqual([]);
  });

  it("cada Server Action exportada llama a requireGrupo", () => {
    const sin = archivosFuente
      .filter((r) => /^src\/app\//.test(r) && /^\s*["']use server["']/.test(readFileSync(r, "utf8")))
      .flatMap((r) => funcionesDelArchivo(r))
      .filter((f) => !llamaAlGuardia(f.llama))
      .map((f) => clave(f.archivo, f.nombre));
    expect(sin).toEqual([]);
  });
});

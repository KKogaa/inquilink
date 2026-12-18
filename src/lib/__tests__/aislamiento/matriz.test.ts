import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CASOS_AISLAMIENTO } from "./helpers/casos";
import { huellaDeGrupo } from "./helpers/huella";
import { crearBaseDePrueba } from "./helpers/base-de-prueba";
import { sembrarDosGrupos, type Mundo } from "./helpers/dos-grupos";

let mundo: { a: Mundo; b: Mundo };
let db: typeof import("@/lib/db").db;
let base: Awaited<ReturnType<typeof crearBaseDePrueba>>;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  ({ db } = await import("@/lib/db"));
  mundo = await sembrarDosGrupos(db);
});

afterAll(async () => {
  await db.$disconnect();
  await base.cerrar();
});

describe.each(Object.entries(CASOS_AISLAMIENTO))("%s", (_clave, caso) => {
  it("B con ids de A no ve ni cambia nada de A", async () => {
    const { a, b } = mundo;
    const antes = await huellaDeGrupo(db, a.ids.grupo);
    const resultado = await caso.ejecutar(b.ctx, { edificio: a.ids.edificio, unidad: a.ids.unidad }, mundo);

    expect(caso.rechazo(resultado, mundo)).toBe(true);
    const texto = JSON.stringify(resultado) ?? "";
    expect(texto).not.toContain(a.marca);
    for (const id of Object.values(a.ids)) expect(texto).not.toContain(id);
    expect(await huellaDeGrupo(db, a.ids.grupo)).toEqual(antes);
  });

  it("un id ajeno responde igual que uno inexistente", async () => {
    if (!caso.igualAlDesconocido) return;
    const { a, b } = mundo;
    const ajeno = await caso.ejecutar(b.ctx, { edificio: a.ids.edificio, unidad: a.ids.unidad }, mundo);
    const inexistente = await caso.ejecutar(b.ctx, { edificio: "no-existe", unidad: "no-existe" }, mundo);
    expect(JSON.stringify(ajeno)).toBe(JSON.stringify(inexistente));
  });

  it("control positivo: A si lo logra sobre sus propios ids", async () => {
    const { a } = mundo;
    const resultado = await caso.ejecutar(a.ctx, { edificio: a.ids.edificio, unidad: a.ids.unidad }, mundo);
    expect(caso.exito(resultado, mundo)).toBe(true);
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { crearBaseDePrueba } from "./helpers/base-de-prueba";
import { huellaDeGrupo } from "./helpers/huella";
import { sembrarDosGrupos, type Mundo } from "./helpers/dos-grupos";

const mocks = vi.hoisted(() => ({ requireGrupo: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireGrupo: mocks.requireGrupo,
  UnauthorizedError: class extends Error {},
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

let mundo: { a: Mundo; b: Mundo };
let db: typeof import("@/lib/db").db;
let base: Awaited<ReturnType<typeof crearBaseDePrueba>>;
let edificios: typeof import("@/app/edificios/actions");
let unidades: typeof import("@/app/edificios/[id]/unidades/actions");

const form = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

beforeAll(async () => {
  base = await crearBaseDePrueba();
  ({ db } = await import("@/lib/db"));
  mundo = await sembrarDosGrupos(db);
  edificios = await import("@/app/edificios/actions");
  unidades = await import("@/app/edificios/[id]/unidades/actions");
  mocks.requireGrupo.mockResolvedValue(mundo.b.ctx);
});

afterAll(async () => {
  await db.$disconnect();
  await base.cerrar();
});

describe("POST forjado de B con ids de A", () => {
  it("no edita ni borra el edificio de A", async () => {
    const { a } = mundo;
    const antes = await huellaDeGrupo(db, a.ids.grupo);
    const datos = { id: a.ids.edificio, name: "Hackeado", address: "Calle X", district: "", notes: "" };

    expect((await edificios.updateBuilding(null, form(datos))).ok).toBe(false);
    expect((await edificios.deleteBuilding(null, form({ id: a.ids.edificio }))).ok).toBe(false);
    expect(await huellaDeGrupo(db, a.ids.grupo)).toBe(antes);
  });

  it("no crea, edita ni borra unidades de A", async () => {
    const { a } = mundo;
    const antes = await huellaDeGrupo(db, a.ids.grupo);
    const datos = { label: "HACK", floor: "", bedrooms: "", area: "", notes: "" };

    expect((await unidades.createUnit(null, form({ ...datos, propertyId: a.ids.edificio }))).ok).toBe(false);
    expect((await unidades.updateUnit(null, form({ ...datos, id: a.ids.unidad, propertyId: a.ids.edificio }))).ok).toBe(false);
    expect((await unidades.deleteUnit(null, form({ id: a.ids.unidad }))).ok).toBe(false);
    expect(await huellaDeGrupo(db, a.ids.grupo)).toBe(antes);
  });

  it("control positivo: B si edita su propio edificio", async () => {
    const { b } = mundo;
    const datos = { id: b.ids.edificio, name: "Renombrado B", address: "Calle B 2", district: "", notes: "" };
    expect((await edificios.updateBuilding(null, form(datos))).ok).toBe(true);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ContextoGrupo } from "../grupo";
import { crearBaseDePrueba } from "./aislamiento/helpers/base-de-prueba";

let base: Awaited<ReturnType<typeof crearBaseDePrueba>>;
let db: typeof import("../db").db;
let ctx: ContextoGrupo;
let unidadId: string;
let otraUnidadId: string;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  ({ db } = await import("../db"));
  const grupo = await db.grupo.create({ data: { nombre: "Grupo de prueba" } });
  ctx = { userId: "user_prueba", email: null, grupoId: grupo.id, rol: "OWNER", legado: false };
  const edificio = await db.property.create({ data: { grupoId: grupo.id, name: "Edificio", address: "Calle 1" } });
  unidadId = (await db.unit.create({ data: { propertyId: edificio.id, label: "101" } })).id;
  otraUnidadId = (await db.unit.create({ data: { propertyId: edificio.id, label: "102" } })).id;
});

afterAll(async () => {
  await db.$disconnect();
  await base.cerrar();
});

const foto = { pathname: "unidades/a.jpg", contentType: "image/jpeg", sizeBytes: 2048, caption: "" };

async function lib() {
  return import("../fotos");
}

describe("fotoSchema", () => {
  it("acepta imagenes y rechaza otros tipos o tamanos invalidos", async () => {
    const { fotoSchema } = await lib();
    expect(fotoSchema.parse(foto).caption).toBeNull();
    expect(fotoSchema.safeParse({ ...foto, contentType: "application/pdf" }).success).toBe(false);
    expect(fotoSchema.safeParse({ ...foto, sizeBytes: 0 }).success).toBe(false);
    expect(fotoSchema.safeParse({ ...foto, pathname: " " }).success).toBe(false);
  });
});

describe("fotos", () => {
  it("lista en sortOrder, permite reordenar y no mezcla unidades", async () => {
    const { fotoSchema, createPhoto, updatePhoto, listPhotos } = await lib();
    const datos = (pathname: string) => fotoSchema.parse({ ...foto, pathname });
    const a = await createPhoto(ctx, unidadId, datos("a"));
    const b = await createPhoto(ctx, unidadId, datos("b"));
    await createPhoto(ctx, otraUnidadId, datos("otra"));
    if (!a.ok || !b.ok) throw new Error("no se creo");

    expect((await listPhotos(ctx, unidadId)).map((f) => f.pathname)).toEqual(["a", "b"]);
    await updatePhoto(ctx, b.id, { caption: "Sala", sortOrder: -0 });
    await updatePhoto(ctx, a.id, { caption: null, sortOrder: 5 });
    const lista = await listPhotos(ctx, unidadId);
    expect(lista.map((f) => f.pathname)).toEqual(["b", "a"]);
    expect(lista[0].caption).toBe("Sala");
    expect((await listPhotos(ctx, otraUnidadId)).map((f) => f.pathname)).toEqual(["otra"]);
  });

  it("una foto de reparacion exige que la reparacion sea de la unidad", async () => {
    const { fotoSchema, createPhoto } = await lib();
    const orden = await db.maintenanceOrder.create({
      data: { unitId: otraUnidadId, title: "x", category: "OTHER", priority: "LOW", status: "REPORTED", reportedAt: new Date() },
    });
    expect(await createPhoto(ctx, unidadId, fotoSchema.parse(foto), orden.id)).toEqual({
      ok: false,
      error: "La reparacion no pertenece a la unidad",
    });
    expect((await createPhoto(ctx, otraUnidadId, fotoSchema.parse(foto), orden.id)).ok).toBe(true);
  });
});

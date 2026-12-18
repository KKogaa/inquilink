import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearBaseDePrueba } from "./aislamiento/helpers/base-de-prueba";

let db: typeof import("@/lib/db").db;
let grupo: typeof import("@/lib/grupo");
let edificios: typeof import("@/lib/edificios");
let base: Awaited<ReturnType<typeof crearBaseDePrueba>>;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  ({ db } = await import("@/lib/db"));
  grupo = await import("@/lib/grupo");
  edificios = await import("@/lib/edificios");
});

afterAll(async () => {
  await db.$disconnect();
  await base.cerrar();
});

describe("resolverGrupo", () => {
  it("una cuenta nueva recibe su grupo personal, la membresia OWNER y su Usuario", async () => {
    const r = await grupo.resolverGrupo("user_nuevo", "n@prueba.pe", "Nueva Persona");
    expect(r).toEqual({ grupoId: "g_user_nuevo", rol: "OWNER" });
    expect(await db.membresia.count({ where: { userId: "user_nuevo", grupoId: "g_user_nuevo", rol: "OWNER" } })).toBe(1);
    expect((await db.usuario.findUnique({ where: { id: "user_nuevo" } }))?.grupoActivoId).toBe("g_user_nuevo");
  });

  it("una segunda llamada devuelve el mismo grupo sin crear otro", async () => {
    await grupo.resolverGrupo("user_dos", null, null);
    const antes = await db.grupo.count();
    const r = await grupo.resolverGrupo("user_dos", null, null);
    expect(r.grupoId).toBe("g_user_dos");
    expect(await db.grupo.count()).toBe(antes);
  });

  it("dos llamadas simultaneas dejan un solo grupo", async () => {
    const [x, y] = await Promise.all([
      grupo.resolverGrupo("user_carrera", null, null),
      grupo.resolverGrupo("user_carrera", null, null),
    ]);
    expect(x.grupoId).toBe(y.grupoId);
    expect(await db.grupo.count({ where: { id: "g_user_carrera" } })).toBe(1);
    expect(await db.membresia.count({ where: { userId: "user_carrera" } })).toBe(1);
  });

  it("un grupo activo del que ya no es miembro cae a su membresia mas antigua", async () => {
    await grupo.resolverGrupo("user_viejo", null, null);
    await db.usuario.update({ where: { id: "user_viejo" }, data: { grupoActivoId: "g_ajeno" } });
    const r = await grupo.resolverGrupo("user_viejo", null, null);
    expect(r.grupoId).toBe("g_user_viejo");
  });
});

describe("filas sin grupo (legado)", () => {
  const ctx = (legado: boolean) => ({
    userId: "user_leg",
    email: "leg@prueba.pe",
    grupoId: "g_user_leg",
    rol: "OWNER" as const,
    legado,
  });

  it("solo la cuenta legado ve y edita un edificio con grupoId NULL", async () => {
    await db.grupo.create({ data: { id: "g_user_leg", nombre: "Leg" } });
    const huerfano = await db.property.create({ data: { name: "Huerfano", address: "Calle 0" } });

    expect((await edificios.listBuildings(ctx(false))).map((e) => e.id)).not.toContain(huerfano.id);
    expect(await edificios.getBuilding(ctx(false), huerfano.id)).toBeNull();
    expect((await edificios.listBuildings(ctx(true))).map((e) => e.id)).toContain(huerfano.id);
    expect(await edificios.getBuilding(ctx(true), huerfano.id)).not.toBeNull();

    const datos = { name: "Renombrado", address: "Calle 0", district: null, notes: null };
    expect(await edificios.updateBuilding(ctx(false), huerfano.id, datos)).toBe(false);
    expect(await edificios.updateBuilding(ctx(true), huerfano.id, datos)).toBe(true);
    expect((await db.property.findUnique({ where: { id: huerfano.id } }))?.grupoId).toBeNull();
  });
});

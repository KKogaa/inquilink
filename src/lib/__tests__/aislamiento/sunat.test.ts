import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { crearBaseDePrueba } from "./helpers/base-de-prueba";
import { sembrarDosGrupos, type Mundo } from "./helpers/dos-grupos";
import { huellaDeGrupo } from "./helpers/huella";

const mocks = vi.hoisted(() => ({ requireGrupo: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireGrupo: mocks.requireGrupo,
  UnauthorizedError: class extends Error {},
}));
vi.mock("../../auth", () => ({
  requireGrupo: mocks.requireGrupo,
  UnauthorizedError: class extends Error {},
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), notFound: vi.fn() }));
vi.mock("@/app/sunat/pago-form", () => ({ PagoForm: () => null, YaPagueForm: () => null }));
vi.mock("@/app/sunat/configuracion/forms", () => ({
  RucForm: ({ ruc }: { ruc: string | null }) => `RUC=${ruc}`,
  VencimientosForm: () => null,
}));

let mundo: { a: Mundo; b: Mundo };
let db: typeof import("@/lib/db").db;
let base: Awaited<ReturnType<typeof crearBaseDePrueba>>;

const form = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};
const html = async (pagina: Promise<React.ReactElement>) => renderToStaticMarkup(await pagina);

beforeAll(async () => {
  base = await crearBaseDePrueba();
  ({ db } = await import("@/lib/db"));
  mundo = await sembrarDosGrupos(db);
  mocks.requireGrupo.mockResolvedValue(mundo.b.ctx);
});

afterAll(async () => {
  await db.$disconnect();
  await base.cerrar();
});

describe("POST forjado de B sobre SUNAT", () => {
  it("no edita ni borra el pago 1683 de A", async () => {
    const acciones = await import("@/app/sunat/pago-actions");
    const { a } = mundo;
    const antes = await huellaDeGrupo(db, a.ids.grupo);
    const datos = { periodo: "2026-01", currency: "PEN", amountCents: "1.00", paidAt: "2026-03-01", numeroOrden: "HACK" };

    const edicion = await acciones.savePago1683(null, form({ ...datos, id: a.ids.sunatPago }));
    expect(edicion).toMatchObject({ ok: false, error: "El pago no existe" });
    await acciones.deletePago1683(form({ id: a.ids.sunatPago }));
    expect(await huellaDeGrupo(db, a.ids.grupo)).toBe(antes);
  });

  it("rechaza un pago ligado al edificio de A", async () => {
    const acciones = await import("@/app/sunat/pago-actions");
    const { a } = mundo;
    const antes = await huellaDeGrupo(db, a.ids.grupo);
    const datos = { periodo: "2026-01", currency: "PEN", amountCents: "1.00", paidAt: "2026-03-01", numeroOrden: "HACK" };

    const resultado = await acciones.savePago1683(null, form({ ...datos, propertyId: a.ids.edificio }));
    expect(resultado).toMatchObject({ ok: false, error: "El edificio no existe" });
    expect(await db.sunatPago.count({ where: { numeroOrden: "HACK" } })).toBe(0);
    expect(await huellaDeGrupo(db, a.ids.grupo)).toBe(antes);
  });

  it("acepta un pago ligado al edificio de B y lo guarda en el grupo de B", async () => {
    const acciones = await import("@/app/sunat/pago-actions");
    const { b } = mundo;
    const datos = { periodo: "2026-04", currency: "PEN", amountCents: "2.00", paidAt: "2026-05-01", numeroOrden: "PROPIO" };

    expect(await acciones.savePago1683(null, form({ ...datos, propertyId: b.ids.edificio }))).toEqual({ ok: true });
    expect(await db.sunatPago.findFirst({ where: { numeroOrden: "PROPIO" } })).toMatchObject({
      grupoId: b.ids.grupo,
      propertyId: b.ids.edificio,
    });
  });

  it("guardar el RUC y las fechas de B no toca la configuracion de A", async () => {
    const acciones = await import("@/app/sunat/configuracion/actions");
    const { a, b } = mundo;
    const antes = await huellaDeGrupo(db, a.ids.grupo);

    expect(await acciones.saveRuc(null, form({ ruc: "20100000009" }))).toEqual({ ok: true });
    const meses = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`mes-${i + 1}`, ""]));
    expect(await acciones.saveVencimientos(null, form({ anio: "2026", ...meses, "mes-1": "2026-02-26" }))).toEqual({ ok: true });

    expect(await huellaDeGrupo(db, a.ids.grupo)).toBe(antes);
    expect(await db.ownerSettings.findUnique({ where: { grupoId: b.ids.grupo } })).toMatchObject({ ruc: "20100000009" });
    await db.ownerSettings.update({ where: { grupoId: b.ids.grupo }, data: { ruc: b.ruc } });
    await db.sunatVencimiento.updateMany({ where: { grupoId: b.ids.grupo, year: 2026, month: 1 }, data: { dueDate: new Date("2026-02-25") } });
  });
});

describe("cada grupo con su RUC", () => {
  it("deriva el vencimiento del cronograma desde el RUC de su grupo", async () => {
    const { fechaVencimiento1683 } = await import("@/lib/sunat-vencimiento");
    const { a, b } = mundo;
    expect(await fechaVencimiento1683(a.ctx, 2026, 3)).toEqual(new Date("2026-04-20"));
    expect(await fechaVencimiento1683(b.ctx, 2026, 3)).toEqual(new Date("2026-04-22"));
  });
});

describe("cifras de SUNAT de B", () => {
  it("el resumen anual usa solo el alquiler y los pagos de B", async () => {
    const { getResumenSunatAnual } = await import("@/lib/sunat-anual-queries");
    const { a, b } = mundo;
    const [pen] = await getResumenSunatAnual(b.ctx, 2026);
    expect(JSON.stringify(pen)).not.toContain(a.marca);
    expect(pen.total.sunat?.pagadoCents).toBe(7800);
    expect(pen.total.baseCents).toBe(150000);
    expect((await getResumenSunatAnual(a.ctx, 2026))[0].total.sunat?.pagadoCents).toBe(7500);
  });

  it("el aviso del tablero ignora los pagos de A", async () => {
    const { getAvisos1683 } = await import("@/lib/sunat-aviso");
    const { a, b } = mundo;
    const ahora = new Date("2026-03-15T17:00:00Z");
    expect((await getAvisos1683(a.ctx, ahora)).avisos).toEqual([]);
    expect((await getAvisos1683(b.ctx, ahora)).avisos).toEqual([
      { tipo: "vencido", period: { year: 2026, month: 1 }, dueDate: new Date("2026-02-25"), montos: [{ currency: "PEN", cents: 7500 }] },
    ]);
  });

  it("la seccion de pago de /sunat muestra solo los pagos de cada grupo", async () => {
    const { PagoSeccion } = await import("@/app/sunat/pago-seccion");
    const { a, b } = mundo;
    const deB = renderToStaticMarkup(await PagoSeccion({ ctx: b.ctx, period: { year: 2026, month: 2 } }));
    expect(deB).toContain(b.marca);
    expect(deB).not.toContain(a.marca);
    const deA = renderToStaticMarkup(await PagoSeccion({ ctx: a.ctx, period: { year: 2026, month: 1 } }));
    expect(deA).toContain(a.marca);
    expect(deA).not.toContain(b.marca);
  });

  it("/sunat/configuracion muestra el RUC de B y no el de A", async () => {
    const { default: Pagina } = await import("@/app/sunat/configuracion/page");
    const props = { params: Promise.resolve({}), searchParams: Promise.resolve({ anio: "2026" }) };
    const marcado = await html((Pagina as (p: never) => Promise<React.ReactElement>)(props as never));
    expect(marcado).toContain(mundo.b.ruc);
    expect(marcado).not.toContain(mundo.a.ruc);
  });

  it("/sunat/anual no contiene nada de A", async () => {
    const { default: Pagina } = await import("@/app/sunat/anual/page");
    const props = { params: Promise.resolve({}), searchParams: Promise.resolve({ anio: "2026", edificio: mundo.a.ids.edificio }) };
    const marcado = await html((Pagina as (p: never) => Promise<React.ReactElement>)(props as never));
    expect(marcado).not.toContain(mundo.a.marca);
    expect(marcado).not.toContain(mundo.a.ids.edificio);
  });

  it("/resumen/csv de B no trae filas de A", async () => {
    const { GET } = await import("@/app/resumen/csv/route");
    const cuerpo = await (await GET(new Request("http://localhost/resumen/csv?anio=2026"))).text();
    expect(cuerpo).toContain(mundo.b.marca);
    expect(cuerpo).not.toContain(mundo.a.marca);
  });
});

describe("regla de filas sin grupo (solo cuentas heredadas)", () => {
  it("una cuenta heredada ve y edita la configuracion sin grupo, sin moverla", async () => {
    const { getRuc, guardarRuc, getVencimientosDelAnio } = await import("@/lib/sunat-vencimiento");
    const grupo = await db.grupo.create({ data: { nombre: "Heredado" } });
    const heredada = { userId: "u_h", email: null, grupoId: grupo.id, rol: "OWNER" as const, legado: true };
    const nueva = { ...heredada, userId: "u_n", legado: false };
    await db.ownerSettings.create({ data: { id: "owner", ruc: "20999999990" } });
    await db.sunatVencimiento.create({ data: { year: 2030, month: 1, dueDate: new Date("2030-02-01") } });

    expect(await getRuc(heredada)).toBe("20999999990");
    expect(await getRuc(nueva)).toBeNull();
    expect((await getVencimientosDelAnio(heredada, 2030)).size).toBe(1);
    expect((await getVencimientosDelAnio(nueva, 2030)).size).toBe(0);

    await guardarRuc(heredada, "20999999991");
    expect(await db.ownerSettings.findUnique({ where: { id: "owner" } })).toMatchObject({ ruc: "20999999991", grupoId: null });
    expect(await db.ownerSettings.count({ where: { grupoId: grupo.id } })).toBe(0);

    await guardarRuc(nueva, "20888888880");
    expect(await getRuc(nueva)).toBe("20888888880");
    expect(await getRuc(heredada)).toBe("20888888880");
    expect(await db.ownerSettings.findUnique({ where: { id: "owner" } })).toMatchObject({ ruc: "20999999991" });
  });
});

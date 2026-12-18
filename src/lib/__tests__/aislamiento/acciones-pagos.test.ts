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
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

let mundo: { a: Mundo; b: Mundo };
let db: typeof import("@/lib/db").db;
let base: Awaited<ReturnType<typeof crearBaseDePrueba>>;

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

const form = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

describe("POST forjado de B con ids de A (inquilinos, contratos y pagos)", () => {
  it("no registra pagos, garantia ni salida sobre el contrato de A", async () => {
    const { a } = mundo;
    const antes = await huellaDeGrupo(db, a.ids.grupo);
    const acciones = await import("@/app/actions");

    const pago = await acciones.registerPayment(
      form({ leaseId: a.ids.contrato, paidAt: "2026-01-03", amount: "100", currency: "PEN", method: "CASH", period: "2026-01" }),
    );
    const garantia = await acciones.registerDepositMovement(
      form({ leaseId: a.ids.contrato, type: "REFUNDED", occurredAt: "2026-01-03", amount: "100", method: "CASH" }),
    );
    const salida = await acciones.registerMoveOut(form({ leaseId: a.ids.contrato, movedOutAt: "2026-12-01" }));

    for (const r of [pago, garantia, salida]) expect(r).toEqual({ ok: false, error: "El contrato no existe" });
    await acciones.generateChargesForPeriod(form({ period: "2026-02", propertyId: a.ids.edificio }));
    expect(await huellaDeGrupo(db, a.ids.grupo)).toBe(antes);
  });

  it("no cambia la renta ni los terminos del contrato de A", async () => {
    const { a } = mundo;
    const antes = await huellaDeGrupo(db, a.ids.grupo);
    const { changeRentAction } = await import("@/app/contratos/[id]/renta/actions");
    const { updateLeaseAction } = await import("@/app/contratos/[id]/editar/actions");

    expect(await changeRentAction(form({ leaseId: a.ids.contrato, period: "2030-01", rent: "1700" }))).toEqual({
      error: "El contrato no existe",
    });
    const edicion = await updateLeaseAction(
      null,
      form({ id: a.ids.contrato, endDate: "", signedAt: "", dueDay: "5", noticeDays: "30", notes: "Hackeado" }),
    );
    expect(edicion?.error).toBe("El contrato no existe");
    expect(await huellaDeGrupo(db, a.ids.grupo)).toBe(antes);
  });

  it("no crea un contrato con la unidad y el inquilino de A", async () => {
    const { a } = mundo;
    const antes = await huellaDeGrupo(db, a.ids.grupo);
    const { createLeaseAction } = await import("@/app/contratos/actions");

    const r = await createLeaseAction(
      form({
        unitId: a.ids.unidad,
        tenantId: a.ids.inquilino,
        startDate: "2026-03-01",
        endDate: "",
        signedAt: "2026-02-20",
        rent: "1000",
        currency: "PEN",
        dueDay: "5",
        deposit: "1000",
        advance: "1000",
        depositReceived: "on",
        advancePaid: "on",
        method: "CASH",
      }),
    );
    expect(r).toEqual({ error: "La unidad no existe" });
    expect(await huellaDeGrupo(db, a.ids.grupo)).toBe(antes);
  });

  it("no crea, edita ni borra inquilinos de A", async () => {
    const { a } = mundo;
    const antes = await huellaDeGrupo(db, a.ids.grupo);
    const acciones = await import("@/app/inquilinos/actions");
    const datos = { fullName: "Hackeado", docType: "DNI", docNumber: "12345678", phone: "", email: "", notes: "" };

    const creado = await acciones.createTenantAction(null, form({ ...datos, propertyId: a.ids.edificio }));
    const editado = await acciones.updateTenantAction(null, form({ ...datos, id: a.ids.inquilino, propertyId: a.ids.edificio }));
    const borrado = await acciones.deleteTenantAction(null, form({ id: a.ids.inquilino, propertyId: a.ids.edificio }));

    expect(creado?.error).toBe("El edificio no existe");
    expect(editado?.error).toBe("El inquilino no existe");
    expect(borrado?.error).toBe("El inquilino no existe");
    expect(await huellaDeGrupo(db, a.ids.grupo)).toBe(antes);
  });

  it("control positivo: B si registra un pago en su propio contrato", async () => {
    const { b } = mundo;
    const { registerPayment } = await import("@/app/actions");
    const r = await registerPayment(
      form({ leaseId: b.ids.contrato, paidAt: "2026-01-03", amount: "100", currency: "PEN", method: "CASH", period: "2026-01" }),
    );
    expect(r).toEqual({ ok: true });
  });
});

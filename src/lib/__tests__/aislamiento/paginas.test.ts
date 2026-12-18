import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { crearBaseDePrueba } from "./helpers/base-de-prueba";
import { sembrarDosGrupos, type Mundo } from "./helpers/dos-grupos";

const mocks = vi.hoisted(() => ({ requireGrupo: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireGrupo: mocks.requireGrupo,
  UnauthorizedError: class extends Error {},
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: vi.fn(),
}));
vi.mock("@/components/payment-form", () => ({ PaymentForm: () => null }));
vi.mock("@/components/aviso-1683", () => ({ Aviso1683: () => null }));
vi.mock("@/components/deposit-forms", () => ({ DepositMovementForm: () => null, MoveOutForm: () => null }));
vi.mock("@/app/actions", () => ({ generateChargesForPeriod: async () => {} }));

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

const html = async (pagina: Promise<React.ReactElement>) => renderToStaticMarkup(await pagina);

describe("paginas como B con ids de A", () => {
  it("/edificios lista solo los edificios de B", async () => {
    const { default: Pagina } = await import("@/app/edificios/page");
    const marcado = await html((Pagina as () => Promise<React.ReactElement>)());
    expect(marcado).toContain(mundo.b.marca);
    expect(marcado).not.toContain(mundo.a.marca);
    expect(marcado).not.toContain(mundo.a.ids.edificio);
  });

  it("/edificios/[id] da notFound para el edificio de A", async () => {
    const { default: Pagina } = await import("@/app/edificios/[id]/page");
    const props = { params: Promise.resolve({ id: mundo.a.ids.edificio }), searchParams: Promise.resolve({}) };
    await expect(Pagina(props as never)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("la pagina de la unidad da notFound para la unidad de A", async () => {
    const { default: Pagina } = await import("@/app/edificios/[id]/unidades/[unitId]/page");
    const props = {
      params: Promise.resolve({ id: mundo.a.ids.edificio, unitId: mundo.a.ids.unidad }),
      searchParams: Promise.resolve({}),
    };
    await expect(Pagina(props as never)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  // Transitorio: las filas de cobranza (getLeaseRowsForPeriod y similares) se acotan en #85;
  // cuando lleguen, este test debe afirmar tambien que no aparece a.marca.
  it("el tablero ignora ?edificio= de A: cae a todos y no lo ofrece como filtro", async () => {
    const { default: Pagina } = await import("@/app/page");
    const props = { params: Promise.resolve({}), searchParams: Promise.resolve({ edificio: mundo.a.ids.edificio }) };
    const marcado = await html(Pagina(props as never));
    expect(marcado).not.toContain(mundo.a.ids.edificio);
    expect(marcado).not.toContain(`Edificio ${mundo.a.marca}</a>`);
    expect(marcado).toContain("Todos los edificios");
  });
});

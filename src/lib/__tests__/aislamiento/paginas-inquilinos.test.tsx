import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { crearBaseDePrueba } from "./helpers/base-de-prueba";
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
const conId = (id: string) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }) as never;

describe("paginas de inquilinos y contratos como B con ids de A", () => {
  it.each([
    ["/contratos/[id]", "@/app/contratos/[id]/page", "contrato"],
    ["/contratos/[id]/editar", "@/app/contratos/[id]/editar/page", "contrato"],
    ["/contratos/[id]/renta", "@/app/contratos/[id]/renta/page", "contrato"],
    ["/inquilinos/[id]", "@/app/inquilinos/[id]/page", "inquilino"],
    ["/inquilinos/[id]/editar", "@/app/inquilinos/[id]/editar/page", "inquilino"],
  ] as const)("%s da notFound para el id de A", async (_ruta, modulo, recurso) => {
    const { default: Pagina } = await import(/* @vite-ignore */ modulo);
    await expect(Pagina(conId(mundo.a.ids[recurso]))).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("/inquilinos solo lista los inquilinos de B", async () => {
    const { default: Pagina } = await import("@/app/inquilinos/page");
    const marcado = await html((Pagina as (p: never) => Promise<React.ReactElement>)({ searchParams: Promise.resolve({}) } as never));
    expect(marcado).toContain(mundo.b.marca);
    expect(marcado).not.toContain(mundo.a.marca);
  });

  it("/contratos/nuevo solo ofrece unidades e inquilinos de B", async () => {
    const { default: Pagina } = await import("@/app/contratos/nuevo/page");
    const marcado = await html((Pagina as (p: never) => Promise<React.ReactElement>)({ searchParams: Promise.resolve({}) } as never));
    expect(marcado).toContain(mundo.b.marca);
    expect(marcado).not.toContain(mundo.a.marca);
  });
});

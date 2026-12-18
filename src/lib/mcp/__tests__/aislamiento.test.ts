import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { crearBaseDePrueba } from "../../__tests__/aislamiento/helpers/base-de-prueba";
import { sembrarDosGrupos, type Mundo } from "../../__tests__/aislamiento/helpers/dos-grupos";

const mocks = vi.hoisted(() => ({ requireGrupoMcp: vi.fn() }));
vi.mock("../auth", () => ({ requireGrupoMcp: mocks.requireGrupoMcp }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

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

describe("herramientas MCP", () => {
  it("ninguna herramienta devuelve datos de otro grupo", async () => {
    const { HERRAMIENTAS } = await import("../herramientas");
    const { ejecutarHerramienta } = await import("../registro");
    expect(HERRAMIENTAS.length).toBeGreaterThan(0);

    mocks.requireGrupoMcp.mockResolvedValue(mundo.b.ctx);
    for (const herramienta of HERRAMIENTAS) {
      const respuesta = await ejecutarHerramienta(herramienta, {}, {});
      const texto = JSON.stringify(respuesta);
      expect(texto).not.toContain(mundo.a.marca);
      expect(texto).not.toContain(mundo.a.ids.edificio);
    }
  });

  it("listar_edificios devuelve los de la cuenta", async () => {
    const { HERRAMIENTAS } = await import("../herramientas");
    const { ejecutarHerramienta } = await import("../registro");
    mocks.requireGrupoMcp.mockResolvedValue(mundo.a.ctx);
    const lista = HERRAMIENTAS.find((h) => h.nombre === "listar_edificios")!;
    const respuesta = await ejecutarHerramienta(lista, {}, {});
    expect(JSON.stringify(respuesta)).toContain(mundo.a.marca);
    expect(JSON.stringify(respuesta)).not.toContain(mundo.b.marca);
  });
});

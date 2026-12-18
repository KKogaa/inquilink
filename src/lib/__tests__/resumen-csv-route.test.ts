import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireGrupo, getPagosDelAnio, UnauthorizedError } = vi.hoisted(() => ({
  requireGrupo: vi.fn(),
  getPagosDelAnio: vi.fn(),
  UnauthorizedError: class extends Error {},
}));
vi.mock("../auth", () => ({ requireGrupo, UnauthorizedError }));
vi.mock("../resumen-anual-queries", () => ({ getPagosDelAnio }));

const ctx = { userId: "user_prueba", grupoId: "g_prueba" };
const { GET } = await import("../../app/resumen/csv/route");
const pedir = (query: string) => GET(new Request(`http://localhost/resumen/csv${query}`));

describe("GET /resumen/csv", () => {
  beforeEach(() => {
    requireGrupo.mockReset().mockResolvedValue(ctx);
    getPagosDelAnio.mockReset().mockResolvedValue([]);
  });

  it("no consulta nada sin sesion", async () => {
    requireGrupo.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(pedir("?anio=2026")).rejects.toThrow("NEXT_REDIRECT");
    expect(getPagosDelAnio).not.toHaveBeenCalled();
  });

  it("responde 403 fuera de la lista blanca", async () => {
    requireGrupo.mockRejectedValue(new UnauthorizedError("No autorizado"));
    expect((await pedir("?anio=2026")).status).toBe(403);
    expect(getPagosDelAnio).not.toHaveBeenCalled();
  });

  it("descarga el CSV del año pedido", async () => {
    const respuesta = await pedir("?anio=2026");
    expect(respuesta.headers.get("content-disposition")).toContain("inquilink-pagos-2026.csv");
    expect(getPagosDelAnio).toHaveBeenCalledWith(ctx, 2026);
  });

  it("responde 400 sin año", async () => {
    expect((await pedir("")).status).toBe(400);
  });
});

import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireGrupo: vi.fn(),
  createUnit: vi.fn(),
  updateUnit: vi.fn(),
  deleteUnit: vi.fn(),
  createUnitsBulk: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireGrupo: mocks.requireGrupo,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/lib/unidades", () => ({
  createUnit: mocks.createUnit,
  updateUnit: mocks.updateUnit,
  deleteUnit: mocks.deleteUnit,
  createUnitsBulk: mocks.createUnitsBulk,
  bulkUnitsSchema: { safeParse: vi.fn() },
}));

const { UnauthorizedError } = await import("@/lib/auth");
const { bulkUnits, createUnit, deleteUnit, updateUnit } = await import("../actions");

describe("acciones de unidades", () => {
  it.each([createUnit, updateUnit, deleteUnit, bulkUnits])("no escribe sin acceso", async (action) => {
    mocks.requireGrupo.mockRejectedValueOnce(new UnauthorizedError("No autorizado"));

    expect((await action(null, new FormData())).error).toBe("No autorizado");
    expect(mocks.createUnit).not.toHaveBeenCalled();
    expect(mocks.updateUnit).not.toHaveBeenCalled();
    expect(mocks.deleteUnit).not.toHaveBeenCalled();
    expect(mocks.createUnitsBulk).not.toHaveBeenCalled();
  });
});

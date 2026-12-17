import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireOwner: vi.fn(),
  createUnit: vi.fn(),
  updateUnit: vi.fn(),
  deleteUnit: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireOwner: mocks.requireOwner,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/lib/unidades", () => ({
  createUnit: mocks.createUnit,
  updateUnit: mocks.updateUnit,
  deleteUnit: mocks.deleteUnit,
}));

const { UnauthorizedError } = await import("@/lib/auth");
const { createUnit, deleteUnit, updateUnit } = await import("../actions");

describe("acciones de unidades", () => {
  it.each([createUnit, updateUnit, deleteUnit])("no escribe sin acceso", async (action) => {
    mocks.requireOwner.mockRejectedValueOnce(new UnauthorizedError("No autorizado"));

    expect((await action(null, new FormData())).error).toBe("No autorizado");
    expect(mocks.createUnit).not.toHaveBeenCalled();
    expect(mocks.updateUnit).not.toHaveBeenCalled();
    expect(mocks.deleteUnit).not.toHaveBeenCalled();
  });
});

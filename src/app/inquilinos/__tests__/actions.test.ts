import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireOwner: vi.fn(),
  createTenant: vi.fn(),
  updateTenant: vi.fn(),
  deleteTenant: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireOwner: mocks.requireOwner,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/lib/tenants", () => ({
  createTenant: mocks.createTenant,
  updateTenant: mocks.updateTenant,
  deleteTenant: mocks.deleteTenant,
}));

const { UnauthorizedError } = await import("@/lib/auth");
const { createTenantAction, deleteTenantAction, updateTenantAction } = await import("../actions");

describe("acciones de inquilinos", () => {
  it.each([createTenantAction, updateTenantAction, deleteTenantAction])(
    "no escribe sin acceso",
    async (action) => {
      mocks.requireOwner.mockRejectedValueOnce(new UnauthorizedError("No autorizado"));

      expect((await action(null, new FormData()))?.error).toBe("No autorizado");
      expect(mocks.createTenant).not.toHaveBeenCalled();
      expect(mocks.updateTenant).not.toHaveBeenCalled();
      expect(mocks.deleteTenant).not.toHaveBeenCalled();
    },
  );

  it("exige un edificio en el alta", async () => {
    expect((await createTenantAction(null, new FormData()))?.error).toBe("Elige un edificio");
  });
});

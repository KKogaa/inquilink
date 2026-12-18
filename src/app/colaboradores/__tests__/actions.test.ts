import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireDueno: vi.fn(), invitarColaborador: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireDueno: mocks.requireDueno,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/lib/colaboradores", () => ({ invitarColaborador: mocks.invitarColaborador }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { invitar } = await import("../actions");
const { UnauthorizedError } = await import("@/lib/auth");

function form(email: string) {
  const data = new FormData();
  data.set("email", email);
  return data;
}

beforeEach(() => {
  mocks.requireDueno.mockReset().mockResolvedValue({ email: "dueno@ejemplo.com", rol: "OWNER" });
  mocks.invitarColaborador.mockReset().mockResolvedValue({ ok: true });
});

describe("invitar", () => {
  it("un colaborador que lo llama por POST directo es rechazado sin invitar", async () => {
    mocks.requireDueno.mockRejectedValue(new UnauthorizedError("Solo el dueno puede hacer esto"));
    const result = await invitar(null, form("ayuda@ejemplo.com"));
    expect(result).toMatchObject({ ok: false, error: "Solo el dueno puede hacer esto" });
    expect(mocks.invitarColaborador).not.toHaveBeenCalled();
  });

  it("el dueno invita", async () => {
    expect(await invitar(null, form("ayuda@ejemplo.com"))).toEqual({ ok: true });
    expect(mocks.invitarColaborador).toHaveBeenCalledWith(
      { email: "ayuda@ejemplo.com" },
      "dueno@ejemplo.com",
    );
  });
});

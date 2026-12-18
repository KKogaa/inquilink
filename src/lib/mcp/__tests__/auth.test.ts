import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const esClerk = vi.fn();
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({ users: { getUser } }),
  auth: vi.fn(),
  currentUser: vi.fn(),
}));
vi.mock("@clerk/mcp-tools/next", () => ({ isClerkAuthInfo: (info: unknown) => esClerk(info) }));

const { requireOwnerMcp } = await import("../auth");
const { UnauthorizedError } = await import("../../auth");

const authInfo = { extra: { userId: "user_1" } };

function usuarioConCorreo(email: string | null) {
  getUser.mockResolvedValue({ primaryEmailAddress: email ? { emailAddress: email } : null });
}

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.INQUILINK_ALLOWED_EMAILS;
  esClerk.mockReturnValue(true);
});

describe("requireOwnerMcp", () => {
  it("rechaza authInfo ausente o que no es de Clerk", async () => {
    esClerk.mockReturnValue(false);
    await expect(requireOwnerMcp(undefined)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(getUser).not.toHaveBeenCalled();
  });

  it("rechaza un correo fuera de la lista", async () => {
    process.env.INQUILINK_ALLOWED_EMAILS = "yo@ejemplo.com";
    usuarioConCorreo("otro@ejemplo.com");
    await expect(requireOwnerMcp(authInfo)).rejects.toThrow("Esta cuenta no tiene acceso a Inquilink");
  });

  it("rechaza una cuenta sin correo cuando hay lista", async () => {
    process.env.INQUILINK_ALLOWED_EMAILS = "yo@ejemplo.com";
    usuarioConCorreo(null);
    await expect(requireOwnerMcp(authInfo)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("admite un correo de la lista sin importar mayusculas", async () => {
    process.env.INQUILINK_ALLOWED_EMAILS = "yo@ejemplo.com";
    usuarioConCorreo("Yo@Ejemplo.com");
    await expect(requireOwnerMcp(authInfo)).resolves.toEqual({
      userId: "user_1",
      email: "yo@ejemplo.com",
    });
    expect(getUser).toHaveBeenCalledWith("user_1");
  });

  it("con lista vacia admite cualquier cuenta, como requireOwner", async () => {
    usuarioConCorreo("cualquiera@ejemplo.com");
    await expect(requireOwnerMcp(authInfo)).resolves.toMatchObject({ userId: "user_1" });
  });
});

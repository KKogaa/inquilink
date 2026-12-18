import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const esClerk = vi.fn();
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({ users: { getUser } }),
  auth: vi.fn(),
  currentUser: vi.fn(),
}));
vi.mock("../../grupo", () => ({
  resolverGrupo: vi.fn(async () => ({ grupoId: "g_user_1", rol: "OWNER" })),
}));
vi.mock("@clerk/mcp-tools/next", () => ({ isClerkAuthInfo: (info: unknown) => esClerk(info) }));

const { requireGrupoMcp } = await import("../auth");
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

describe("requireGrupoMcp", () => {
  it("rechaza authInfo ausente o que no es de Clerk", async () => {
    esClerk.mockReturnValue(false);
    await expect(requireGrupoMcp(undefined)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(getUser).not.toHaveBeenCalled();
  });

  it("rechaza un correo fuera de la lista", async () => {
    process.env.INQUILINK_ALLOWED_EMAILS = "yo@ejemplo.com";
    usuarioConCorreo("otro@ejemplo.com");
    await expect(requireGrupoMcp(authInfo)).rejects.toThrow("Esta cuenta no tiene acceso a Inquilink");
  });

  it("rechaza una cuenta sin correo cuando hay lista", async () => {
    process.env.INQUILINK_ALLOWED_EMAILS = "yo@ejemplo.com";
    usuarioConCorreo(null);
    await expect(requireGrupoMcp(authInfo)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("admite un correo de la lista sin importar mayusculas", async () => {
    process.env.INQUILINK_ALLOWED_EMAILS = "yo@ejemplo.com";
    usuarioConCorreo("Yo@Ejemplo.com");
    await expect(requireGrupoMcp(authInfo)).resolves.toEqual({
      userId: "user_1",
      email: "yo@ejemplo.com",
      grupoId: "g_user_1",
      rol: "OWNER",
      legado: true,
    });
    expect(getUser).toHaveBeenCalledWith("user_1");
  });

  it("con lista vacia admite cualquier cuenta, como requireGrupo", async () => {
    usuarioConCorreo("cualquiera@ejemplo.com");
    await expect(requireGrupoMcp(authInfo)).resolves.toMatchObject({ userId: "user_1" });
  });
});

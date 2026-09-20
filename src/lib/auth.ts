import { auth, currentUser } from "@clerk/nextjs/server";

/**
 * Lista blanca de correos con acceso, separada por comas en INQUILINK_ALLOWED_EMAILS.
 * Vacia = cualquier cuenta autenticada entra, asi que en produccion conviene
 * definirla y poner el registro en "Restricted" en el panel de Clerk.
 */
function allowedEmails(): string[] {
  return (process.env.INQUILINK_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export class UnauthorizedError extends Error {
  constructor(message = "No autorizado") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/**
 * Exige sesion valida y, si hay lista blanca, que el correo este en ella.
 * Usar en cada pagina y Server Action: las actions son alcanzables por POST directo.
 */
export async function requireOwner(): Promise<{ userId: string; email: string | null }> {
  const { userId } = await auth();
  if (!userId) throw new UnauthorizedError();

  const list = allowedEmails();
  const user = await currentUser();
  const email = user?.primaryEmailAddress?.emailAddress?.toLowerCase() ?? null;

  if (list.length > 0 && (!email || !list.includes(email))) {
    throw new UnauthorizedError("Esta cuenta no tiene acceso a Inquilink");
  }

  return { userId, email };
}

/** Igual que requireOwner pero sin lanzar: para decidir que mostrar en la UI. */
export async function getOwner() {
  try {
    return await requireOwner();
  } catch {
    return null;
  }
}

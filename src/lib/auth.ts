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

/** La cuenta tiene sesion pero no figura en la lista blanca. */
export class UnauthorizedError extends Error {
  constructor(message = "No autorizado") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/**
 * Puerta unica de acceso. `auth.protect()` manda a /sign-in a quien no tenga sesion
 * (y responde 404 si la peticion no es de documento, como una Server Action).
 *
 * Va en **cada** pagina y Server Action: el proxy ya no protege por ruta, y ademas
 * las actions son alcanzables por POST directo sin pasar por la UI.
 *
 * Ojo: `auth.protect()` redirige lanzando un error especial de Next, asi que quien
 * llame a esto no debe envolverlo en un catch generico. Captura solo UnauthorizedError.
 */
export async function requireOwner(): Promise<{ userId: string; email: string | null }> {
  const { userId } = await auth.protect();

  const user = await currentUser();
  const email = user?.primaryEmailAddress?.emailAddress?.toLowerCase() ?? null;
  assertEmailPermitido(email);

  return { userId, email };
}

/** Lista blanca de correos: la comparten `requireOwner()` y `requireOwnerMcp()`. */
export function assertEmailPermitido(email: string | null): void {
  const list = allowedEmails();
  if (list.length > 0 && (!email || !list.includes(email))) {
    throw new UnauthorizedError("Esta cuenta no tiene acceso a Inquilink");
  }
}

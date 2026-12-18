import { cache } from "react";
import { auth, currentUser } from "@clerk/nextjs/server";
import { resolverGrupo, type ContextoGrupo } from "./grupo";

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

export type Sesion = { userId: string; email: string | null; nombre: string | null };

/**
 * Sesion de Clerk con la lista blanca aplicada, sin grupo. Para paginas que no trabajan dentro de
 * un grupo (la de invitacion de #41); todo lo demas usa `requireGrupo()`.
 *
 * `auth.protect()` manda a /sign-in a quien no tenga sesion (y responde 404 si la peticion no es de
 * documento, como una Server Action). Redirige lanzando un error especial de Next, asi que quien
 * llame a esto no debe envolverlo en un catch generico. Captura solo UnauthorizedError.
 */
export async function requireSesion(): Promise<Sesion> {
  const { userId } = await auth.protect();

  const user = await currentUser();
  const email = user?.primaryEmailAddress?.emailAddress?.toLowerCase() ?? null;
  assertEmailPermitido(email);

  return { userId, email, nombre: user?.fullName ?? null };
}

/** El contexto de una cuenta ya autenticada: la usan `requireGrupo()` y `requireGrupoMcp()`. */
export async function contextoDeCuenta(cuenta: Sesion): Promise<ContextoGrupo> {
  const { grupoId, rol } = await resolverGrupo(cuenta.userId, cuenta.email, cuenta.nombre);
  return { userId: cuenta.userId, email: cuenta.email, grupoId, rol, legado: enListaBlanca(cuenta.email) };
}

/**
 * Puerta unica de acceso: sesion + grupo activo (se crea el personal si no hay ninguno).
 *
 * Va en **cada** pagina y Server Action: el proxy no protege por ruta, y las actions son
 * alcanzables por POST directo sin pasar por la UI. El contexto que devuelve se pasa a toda
 * funcion de datos. Una resolucion por peticion.
 */
export const requireGrupo = cache(async (): Promise<ContextoGrupo> => {
  return contextoDeCuenta(await requireSesion());
});

/** Hasta #88 los correos de la lista blanca ven tambien las filas sin grupo. */
function enListaBlanca(email: string | null): boolean {
  const list = allowedEmails();
  return list.length > 0 && email !== null && list.includes(email);
}

/** Lista blanca de correos: la comparten `requireSesion()` y `requireGrupoMcp()`. */
export function assertEmailPermitido(email: string | null): void {
  const list = allowedEmails();
  if (list.length > 0 && (!email || !list.includes(email))) {
    throw new UnauthorizedError("Esta cuenta no tiene acceso a Inquilink");
  }
}

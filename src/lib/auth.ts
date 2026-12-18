import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";

export type Rol = "OWNER" | "COLABORADOR";

export type Acceso = { userId: string; email: string | null; rol: Rol };

/**
 * Lista de correos del dueno, separada por comas en INQUILINK_ALLOWED_EMAILS.
 * Es la unica fuente del dueno: no se edita desde la app.
 */
export function correosDueno(): string[] {
  return (process.env.INQUILINK_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

/** La cuenta tiene sesion pero no tiene acceso (o no lo tiene a este recurso). */
export class UnauthorizedError extends Error {
  constructor(message = "No autorizado") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

const SIN_LISTA_EN_PRODUCCION =
  "Inquilink esta bloqueado: falta definir INQUILINK_ALLOWED_EMAILS en el servidor. " +
  "Quien opera el despliegue debe poner el correo del dueno en esa variable de entorno.";

async function resolverAcceso(userId: string): Promise<Acceso> {
  const lista = correosDueno();
  if (lista.length === 0 && process.env.NODE_ENV === "production") {
    throw new UnauthorizedError(SIN_LISTA_EN_PRODUCCION);
  }

  const user = await currentUser();
  const principal = user?.primaryEmailAddress;
  const verificado = principal?.verification?.status === "verified";
  const email = verificado ? (principal?.emailAddress.toLowerCase() ?? null) : null;

  if (lista.length === 0) return { userId, email, rol: "OWNER" };
  if (!email) throw new UnauthorizedError("Esta cuenta no tiene acceso a Inquilink");
  if (lista.includes(email)) return { userId, email, rol: "OWNER" };

  const colaborador = await db.colaborador.findUnique({ where: { email } });
  if (!colaborador) throw new UnauthorizedError("Esta cuenta no tiene acceso a Inquilink");

  if (!colaborador.primerAccesoAt) {
    await db.colaborador.update({ where: { email }, data: { primerAccesoAt: new Date() } });
  }
  return { userId, email, rol: "COLABORADOR" };
}

/**
 * Puerta unica de acceso para dueno y colaboradores. `auth.protect()` manda a /sign-in a
 * quien no tenga sesion (y responde 404 si la peticion no es de documento, como una Server
 * Action).
 *
 * Va en **cada** pagina y Server Action: el proxy ya no protege por ruta, y ademas
 * las actions son alcanzables por POST directo sin pasar por la UI.
 *
 * Ojo: `auth.protect()` redirige lanzando un error especial de Next, asi que quien
 * llame a esto no debe envolverlo en un catch generico. Captura solo UnauthorizedError.
 */
export async function requireOwner(): Promise<Acceso> {
  const { userId } = await auth.protect();
  return resolverAcceso(userId);
}

/** Igual que requireOwner, pero solo deja pasar al dueno (invitar, SUNAT, resumen anual). */
export async function requireDueno(): Promise<Acceso> {
  const acceso = await requireOwner();
  if (acceso.rol !== "OWNER") {
    throw new UnauthorizedError("Solo el dueno puede hacer esto");
  }
  return acceso;
}

/** Rol de quien mira la pagina, sin redirigir ni fallar: para decidir que enlaces mostrar. */
export async function rolActual(): Promise<Rol | null> {
  const { userId } = await auth();
  if (!userId) return null;
  try {
    return (await resolverAcceso(userId)).rol;
  } catch (error) {
    if (error instanceof UnauthorizedError) return null;
    throw error;
  }
}

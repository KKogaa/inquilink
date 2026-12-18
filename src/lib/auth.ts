import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";

export type Rol = "OWNER" | "COLABORADOR";

export type Acceso = { userId: string; email: string | null; rol: Rol };

export function correosDueno(): string[] {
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

/** Va en cada pagina y action. No lo envuelvas en un catch generico: `auth.protect()` redirige lanzando; captura solo UnauthorizedError. */
export async function requireOwner(): Promise<Acceso> {
  const { userId } = await auth.protect();
  return resolverAcceso(userId);
}

export async function requireDueno(): Promise<Acceso> {
  const acceso = await requireOwner();
  if (acceso.rol !== "OWNER") {
    throw new UnauthorizedError("Solo el dueno puede hacer esto");
  }
  return acceso;
}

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

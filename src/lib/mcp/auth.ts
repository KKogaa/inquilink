import { clerkClient } from "@clerk/nextjs/server";
import { isClerkAuthInfo } from "@clerk/mcp-tools/next";
import { assertEmailPermitido, contextoDeCuenta, UnauthorizedError } from "../auth";
import type { ContextoGrupo } from "../grupo";

/**
 * Equivalente de `requireGrupo()` para el endpoint MCP: la identidad sale del token ya
 * verificado por Clerk, nunca de los argumentos de la herramienta, se aplica la misma lista
 * blanca de correos y se resuelve el mismo grupo activo que en la web.
 */
export async function requireGrupoMcp(authInfo: unknown): Promise<ContextoGrupo> {
  const info = authInfo as Parameters<typeof isClerkAuthInfo>[0];
  if (!isClerkAuthInfo(info)) {
    throw new UnauthorizedError();
  }

  const userId = info.extra.userId;
  if (typeof userId !== "string" || !userId) {
    throw new UnauthorizedError();
  }

  const user = await (await clerkClient()).users.getUser(userId);
  const email = user.primaryEmailAddress?.emailAddress?.toLowerCase() ?? null;
  assertEmailPermitido(email);

  const nombre = [user.firstName, user.lastName].filter(Boolean).join(" ") || null;
  return contextoDeCuenta({ userId, email, nombre });
}

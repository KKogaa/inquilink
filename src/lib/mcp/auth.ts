import { clerkClient } from "@clerk/nextjs/server";
import { isClerkAuthInfo } from "@clerk/mcp-tools/next";
import { assertEmailPermitido, UnauthorizedError } from "../auth";

/**
 * Equivalente de `requireOwner()` para el endpoint MCP: la identidad sale del token ya
 * verificado por Clerk, nunca de los argumentos de la herramienta, y se aplica la misma
 * lista blanca de correos.
 */
export async function requireOwnerMcp(
  authInfo: unknown,
): Promise<{ userId: string; email: string | null }> {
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

  return { userId, email };
}

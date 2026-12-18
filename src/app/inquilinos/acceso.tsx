import type { ReactElement } from "react";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";

export async function contextoOAcceso(): Promise<
  { ctx: ContextoGrupo } | { denegado: ReactElement }
> {
  try {
    return { ctx: await requireGrupo() };
  } catch (error) {
    if (!(error instanceof UnauthorizedError)) throw error;
    return {
      denegado: (
        <p className="rounded-lg border border-black/10 p-6 text-sm dark:border-white/15">
          {error.message}
        </p>
      ),
    };
  }
}

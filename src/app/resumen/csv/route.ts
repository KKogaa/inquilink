import { requireGrupo, UnauthorizedError } from "../../../lib/auth";
import type { ContextoGrupo } from "../../../lib/grupo";
import { anioSchema, csvDePagos } from "../../../lib/resumen-anual";
import { getPagosDelAnio } from "../../../lib/resumen-anual-queries";

export async function GET(request: Request): Promise<Response> {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return new Response(error.message, { status: 403 });
    throw error;
  }

  const anio = anioSchema.safeParse(new URL(request.url).searchParams.get("anio"));
  if (!anio.success) return new Response("Año no valido", { status: 400 });

  return new Response(csvDePagos(await getPagosDelAnio(ctx, anio.data)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="inquilink-pagos-${anio.data}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

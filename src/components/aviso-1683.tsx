import Link from "next/link";
import type { ContextoGrupo } from "@/lib/grupo";
import { formatDate, formatPeriod, periodKey } from "@/lib/period";
import { getAviso1683 } from "@/lib/sunat-aviso";

const AMBAR = "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300";
const ROJO = "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300";

export async function Aviso1683({ ctx }: { ctx: ContextoGrupo }) {
  const aviso = await getAviso1683(ctx);
  if (!aviso) return null;

  const periodo = formatPeriod(aviso.period);

  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
        aviso.tipo === "vencido" ? ROJO : AMBAR
      }`}
    >
      {aviso.tipo === "sin fecha" ? (
        <>
          <span>Falta la fecha de vencimiento del 1683 de {periodo}.</span>
          <Link
            href={{ pathname: "/sunat/configuracion", query: { anio: aviso.period.year } }}
            className="font-medium underline">
            Configurar calendario
          </Link>
        </>
      ) : (
        <>
          <span>
            El 1683 de {periodo} {aviso.tipo === "vencido" ? "esta vencido: vencio" : "vence"} el{" "}
            {formatDate(aviso.dueDate)}.
          </span>
          <Link
            href={{ pathname: "/sunat", query: { periodo: periodKey(aviso.period) } }}
            className="font-medium underline"
          >
            Ver el 1683
          </Link>
        </>
      )}
    </div>
  );
}

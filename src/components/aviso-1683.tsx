import Link from "next/link";
import type { ContextoGrupo } from "@/lib/grupo";
import { formatMoney } from "@/lib/money";
import { formatDate, monthName, periodKey } from "@/lib/period";
import { getAvisos1683, type AvisoMes, type MontoPendiente } from "@/lib/sunat-aviso";
import { AvisoRucForm } from "./aviso-ruc-form";

const AMBAR = "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300";
const ROJO = "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300";

function lineaDe(aviso: AvisoMes, { currency, cents }: MontoPendiente): string {
  const monto = formatMoney(cents, currency);
  const mes = monthName(aviso.period).toLowerCase();
  if (aviso.tipo === "vencido") return `Vencido: ${monto} de ${mes}`;
  if (aviso.tipo === "por vencer") return `Paga ${monto} a SUNAT antes del ${formatDate(aviso.dueDate)}`;
  return `Falta la fecha de vencimiento del 1683 de ${mes}: ${monto}`;
}

export async function Aviso1683({ ctx }: { ctx: ContextoGrupo }) {
  const { avisos, falta } = await getAvisos1683(ctx);
  if (avisos.length === 0) return null;

  return (
    <div className="grid gap-2">
      {avisos.map((aviso) => (
        <div
          key={periodKey(aviso.period)}
          role="alert"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            aviso.tipo === "vencido" ? ROJO : AMBAR
          }`}
        >
          <ul className="grid gap-1">
            {aviso.montos.map((monto) => (
              <li key={monto.currency}>{lineaDe(aviso, monto)}</li>
            ))}
          </ul>
          <Link
            href={{ pathname: "/sunat", query: { periodo: periodKey(aviso.period) } }}
            className="font-medium underline"
          >
            Ver el 1683
          </Link>
        </div>
      ))}
      {falta === "ruc" && (
        <div role="alert" className={`grid gap-2 rounded-lg border px-4 py-3 text-sm ${AMBAR}`}>
          <span>Agrega tu RUC para saber cuando vence</span>
          <AvisoRucForm />
        </div>
      )}
    </div>
  );
}

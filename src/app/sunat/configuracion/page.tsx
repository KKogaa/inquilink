import Link from "next/link";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import { formatPeriod } from "@/lib/period";
import { anioSchema, textoVencimiento, ultimoDigitoRuc, URL_CRONOGRAMA_SUNAT } from "@/lib/sunat-calendario";
import { vencimientosDelAnio } from "@/lib/sunat-cronograma";
import { getRuc, getVencimientosDelAnio } from "@/lib/sunat-vencimiento";
import { RucForm, VencimientosForm } from "./forms";

export default async function ConfiguracionSunatPage({
  searchParams,
}: PageProps<"/sunat/configuracion">) {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <p className="text-sm">{error.message}</p>;
    throw error;
  }

  const { anio } = await searchParams;
  const parsed = anioSchema.safeParse(anio);
  const year = parsed.success ? parsed.data : new Date().getFullYear();

  const [ruc, manuales] = await Promise.all([getRuc(ctx), getVencimientosDelAnio(ctx, year)]);
  const meses = vencimientosDelAnio(ruc, year, manuales);

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Configuracion SUNAT</h1>
        <p className="text-sm text-black/60 dark:text-white/60">
          Informacion tributaria: estimado, confirmar con tu contador.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">RUC del propietario</h2>
        <RucForm ruc={ruc} />
        {ruc && (
          <p className="text-sm">
            Ultimo digito del RUC: <strong>{ultimoDigitoRuc(ruc)}</strong>
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Vencimientos del 1683 — periodos {year}</h2>
        <p className="text-sm">
          Calculados con tu RUC segun el{" "}
          <a href={URL_CRONOGRAMA_SUNAT} target="_blank" rel="noreferrer" className="underline">
            cronograma publicado por SUNAT
          </a>
          .
        </p>
        <nav className="flex gap-4 text-sm">
          <Link href={`/sunat/configuracion?anio=${year - 1}`} className="underline">
            {year - 1}
          </Link>
          <strong>{year}</strong>
          <Link href={`/sunat/configuracion?anio=${year + 1}`} className="underline">
            {year + 1}
          </Link>
        </nav>
        <ul className="flex flex-col gap-1 text-sm">
          {meses.map(({ month, calculada, manual }) => (
            <li key={month} className="flex flex-wrap gap-3">
              <span className="w-40 capitalize">{formatPeriod({ year, month })}</span>
              <span>{textoVencimiento(manual ?? calculada, { year, tieneRuc: Boolean(ruc) })}</span>
              {manual && <span className="text-black/60 dark:text-white/60">(cambiada por ti)</span>}
            </li>
          ))}
        </ul>
        <details className="rounded-md border border-black/10 p-3 dark:border-white/15">
          <summary className="cursor-pointer text-sm font-medium">Cambiar una fecha</summary>
          <p className="mt-3 text-sm text-black/60 dark:text-white/60">
            Pon una fecha para cambiar ese mes. Deja el campo vacio para volver a la fecha calculada.
          </p>
          <div className="mt-3">
            <VencimientosForm
              key={year}
              anio={year}
              meses={meses.map(({ month, calculada, manual }) => ({
                month,
                manual: manual?.toISOString().slice(0, 10) ?? "",
                calculada: calculada ? textoVencimiento(calculada) : "sin fecha",
              }))}
            />
          </div>
        </details>
      </section>
    </div>
  );
}

import Link from "next/link";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import { anioSchema, ultimoDigitoRuc, URL_CRONOGRAMA_SUNAT } from "@/lib/sunat-calendario";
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

  const [ruc, vencimientos] = await Promise.all([getRuc(ctx), getVencimientosDelAnio(ctx, year)]);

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
          Ingresa las fechas que corresponden al ultimo digito de tu RUC y verificalas en el{" "}
          <a href={URL_CRONOGRAMA_SUNAT} target="_blank" rel="noreferrer" className="underline">
            cronograma publicado por SUNAT
          </a>
          . Un periodo sin fecha se muestra como &quot;sin fecha&quot;.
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
        <VencimientosForm
          key={year}
          anio={year}
          fechas={Object.fromEntries(vencimientos)}
          tieneRuc={Boolean(ruc)}
        />
      </section>
    </div>
  );
}

import Link from "next/link";
import { requireOwner, UnauthorizedError } from "@/lib/auth";
import { formatMoney } from "@/lib/money";
import { currentPeriod, formatPeriod, periodKey } from "@/lib/period";
import { getProperties } from "@/lib/queries";
import { anioSchema } from "@/lib/resumen-anual";
import type { MontosAnuales, ResumenMoneda } from "@/lib/sunat-anual";
import { getResumenSunatAnual } from "@/lib/sunat-anual-queries";
import { ESTADO_MES_1683_LABELS } from "@/lib/sunat-pago";

export default async function SunatAnualPage({ searchParams }: PageProps<"/sunat/anual">) {
  try {
    await requireOwner();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <p>{error.message}</p>;
    throw error;
  }

  const { anio, edificio } = await searchParams;
  const year = anioSchema.safeParse(anio).data ?? currentPeriod().year;

  const properties = await getProperties();
  const selectedId = properties.find((property) => property.id === edificio)?.id;
  const monedas = await getResumenSunatAnual(year, { propertyId: selectedId });

  const filtros = [{ id: undefined, name: "Todos los edificios" }, ...properties];

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Resumen SUNAT {year}</h1>
          <p className="text-sm text-black/60 dark:text-white/60">
            Cifras estimadas, confirmar con tu contador. Alquiler cobrado segun la fecha de pago; la
            garantia no se incluye.
          </p>
        </div>
        <form className="flex items-end gap-2 text-sm">
          {selectedId && <input type="hidden" name="edificio" value={selectedId} />}
          <label className="grid gap-1">
            Año
            <input
              type="number"
              name="anio"
              required
              min={1000}
              max={9999}
              defaultValue={year}
              className="w-28 rounded-md border border-black/15 bg-transparent px-3 py-2 dark:border-white/20"
            />
          </label>
          <button
            type="submit"
            className="rounded-md border border-black/15 px-3 py-2 dark:border-white/20"
          >
            Ver
          </button>
        </form>
      </section>

      {properties.length > 1 && (
        <nav className="flex flex-wrap gap-2">
          {filtros.map((filtro) => (
            <Link
              key={filtro.id ?? "todos"}
              href={{
                pathname: "/sunat/anual",
                query: filtro.id ? { anio: year, edificio: filtro.id } : { anio: year },
              }}
              className={`rounded-full border px-3 py-1.5 text-sm ${
                filtro.id === selectedId
                  ? "border-transparent bg-foreground text-background"
                  : "border-black/15 dark:border-white/20"
              }`}
            >
              {filtro.name}
            </Link>
          ))}
        </nav>
      )}

      {selectedId && (
        <p className="text-sm text-amber-600">
          El 1683 se paga por propietario, no por edificio: lo pagado, la diferencia y el estado solo
          se muestran en &quot;Todos los edificios&quot;.
        </p>
      )}

      {monedas.map((moneda) => (
        <Tabla key={moneda.currency} year={year} moneda={moneda} conSunat={!selectedId} />
      ))}
    </div>
  );
}

function Tabla({
  year,
  moneda: { currency, filas, total },
  conSunat,
}: {
  year: number;
  moneda: ResumenMoneda;
  conSunat: boolean;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">{currency}</h2>
      <div className="overflow-x-auto rounded-lg border border-black/10 dark:border-white/15">
        <table className="w-full text-left text-sm">
          <thead className="bg-black/[0.03] text-xs uppercase tracking-wide dark:bg-white/[0.06]">
            <tr>
              <th className="px-4 py-2 font-medium">Mes</th>
              <th className="px-4 py-2 text-right font-medium">Alquiler cobrado</th>
              <th className="px-4 py-2 text-right font-medium">Estimado 5%</th>
              {conSunat && (
                <>
                  <th className="px-4 py-2 text-right font-medium">Pagado 1683</th>
                  <th className="px-4 py-2 text-right font-medium">Diferencia</th>
                  <th className="px-4 py-2 font-medium">Estado</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {filas.map((fila) => {
              const period = { year, month: fila.month };
              return (
                <tr key={fila.month} className="border-t border-black/10 dark:border-white/15">
                  <td className="px-4 py-3">
                    <Link
                      href={{ pathname: "/sunat", query: { periodo: periodKey(period) } }}
                      className="hover:underline"
                    >
                      {formatPeriod(period)}
                    </Link>
                  </td>
                  <Montos montos={fila} currency={currency} />
                  {fila.estado && <td className="px-4 py-3">{ESTADO_MES_1683_LABELS[fila.estado]}</td>}
                </tr>
              );
            })}
          </tbody>
          <tfoot className="font-medium">
            <tr className="border-t border-black/10 dark:border-white/15">
              <td className="px-4 py-3">Total {year}</td>
              <Montos montos={total} currency={currency} />
              {conSunat && <td />}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-sm text-black/60 dark:text-white/60">
        Diferencia: pagado menos estimado.
        {currency === "USD" && " La conversion a soles esta pendiente de confirmar con tu contador."}
      </p>
    </section>
  );
}

function Montos({ montos, currency }: { montos: MontosAnuales; currency: ResumenMoneda["currency"] }) {
  const valores = [
    montos.baseCents,
    montos.estimadoCents,
    ...(montos.sunat ? [montos.sunat.pagadoCents, montos.sunat.diferenciaCents] : []),
  ];
  return valores.map((cents, index) => (
    <td key={index} className="px-4 py-3 text-right tabular-nums">
      {formatMoney(cents, currency)}
    </td>
  ));
}

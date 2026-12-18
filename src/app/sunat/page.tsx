import Link from "next/link";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import { formatMoney } from "@/lib/money";
import { formatPeriod, parsePeriodKey, periodKey } from "@/lib/period";
import { getProperties } from "@/lib/queries";
import { rentaRecibidaPorMes, type RentaMoneda } from "@/lib/tax";
import { periodoAPagar } from "@/lib/sunat-pago";
import { PagoSeccion, TarjetaMensual } from "./pago-seccion";

export default async function SunatPage({ searchParams }: PageProps<"/sunat">) {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <p>{error.message}</p>;
    throw error;
  }

  const { periodo, edificio } = await searchParams;
  const period = parsePeriodKey(String(periodo ?? "")) ?? periodoAPagar(new Date());
  const key = periodKey(period);

  const properties = await getProperties(ctx);
  const selectedId = properties.find((property) => property.id === edificio)?.id;
  const monedas = await rentaRecibidaPorMes(ctx, period.year, period.month, { propertyId: selectedId });

  const filtros = [{ id: undefined, name: "Todos los edificios" }, ...properties];

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Formulario 1683 de {formatPeriod(period)}
          </h1>
          <p className="text-sm text-black/60 dark:text-white/60">
            Alquiler cobrado en el mes, segun la fecha de pago. La garantia no se incluye.
          </p>
        </div>
        <form className="flex items-end gap-2 text-sm">
          {selectedId && <input type="hidden" name="edificio" value={selectedId} />}
          <label className="grid gap-1">
            Mes
            <input
              type="month"
              name="periodo"
              required
              defaultValue={key}
              className="rounded-md border border-black/15 bg-transparent px-3 py-2 dark:border-white/20"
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

      <TarjetaMensual ctx={ctx} period={period} />

      <details className="flex flex-col gap-8">
        <summary className="cursor-pointer text-sm font-medium">Ver detalle</summary>
        <div className="flex flex-col gap-8 pt-4">
      {properties.length > 1 && (
        <nav className="flex flex-wrap gap-2">
          {filtros.map((filtro) => (
            <Link
              key={filtro.id ?? "todos"}
              href={{
                pathname: "/sunat",
                query: filtro.id ? { periodo: key, edificio: filtro.id } : { periodo: key },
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

      {monedas.map((moneda) => (
        <Moneda key={moneda.currency} moneda={moneda} />
      ))}

      <PagoSeccion ctx={ctx} period={period} />
        </div>
      </details>
    </div>
  );
}

function Moneda({ moneda }: { moneda: RentaMoneda }) {
  const { currency } = moneda;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">{currency}</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Tarjeta label="Alquiler cobrado" value={formatMoney(moneda.baseCents, currency)} />
        <Tarjeta
          label="Impuesto 5% (estimado, confirmar con tu contador)"
          value={formatMoney(moneda.estimadoCents, currency)}
        />
        <Tarjeta
          label="Otros cobros (no incluidos)"
          value={formatMoney(moneda.otrosCobrosCents, currency)}
        />
      </div>
      {currency === "USD" && (
        <p className="text-sm text-amber-600">
          Base y estimado en dolares. La conversion a soles esta pendiente de que la confirme tu
          contador; no se suman con los montos en soles.
        </p>
      )}
      {moneda.porEdificio.length > 0 && <Desglose moneda={moneda} />}
    </section>
  );
}

function Desglose({ moneda }: { moneda: RentaMoneda }) {
  const { currency } = moneda;
  return (
    <div className="overflow-x-auto rounded-lg border border-black/10 dark:border-white/15">
      <table className="w-full text-left text-sm">
        <thead className="bg-black/[0.03] text-xs uppercase tracking-wide dark:bg-white/[0.06]">
          <tr>
            <th className="px-4 py-2 font-medium">Edificio / unidad</th>
            <th className="px-4 py-2 text-right font-medium">Alquiler cobrado</th>
            <th className="px-4 py-2 text-right font-medium">Estimado 5%</th>
            <th className="px-4 py-2 text-right font-medium">Otros cobros (no incluidos)</th>
          </tr>
        </thead>
        {moneda.porEdificio.map((edificio) => (
          <tbody key={edificio.propertyId}>
            <Fila label={edificio.propertyName} montos={edificio} currency={currency} destacada />
            {edificio.porUnidad.map((unidad) => (
              <Fila key={unidad.unitId} label={unidad.unitLabel} montos={unidad} currency={currency} />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function Fila({
  label,
  montos,
  currency,
  destacada = false,
}: {
  label: string;
  montos: { baseCents: number; estimadoCents: number; otrosCobrosCents: number };
  currency: RentaMoneda["currency"];
  destacada?: boolean;
}) {
  return (
    <tr
      className={`border-t border-black/10 dark:border-white/15 ${destacada ? "font-medium" : ""}`}
    >
      <td className={destacada ? "px-4 py-3" : "py-3 pr-4 pl-8"}>{label}</td>
      <td className="px-4 py-3 text-right tabular-nums">{formatMoney(montos.baseCents, currency)}</td>
      <td className="px-4 py-3 text-right tabular-nums">
        {formatMoney(montos.estimadoCents, currency)}
      </td>
      <td className="px-4 py-3 text-right tabular-nums">
        {formatMoney(montos.otrosCobrosCents, currency)}
      </td>
    </tr>
  );
}

function Tarjeta({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-black/10 px-4 py-3 dark:border-white/15">
      <div className="text-xs uppercase tracking-wide text-black/50 dark:text-white/50">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

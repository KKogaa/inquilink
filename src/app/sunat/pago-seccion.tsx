import { CURRENCIES, type Currency } from "@/lib/domain";
import { centsToAmount, formatMoney } from "@/lib/money";
import { formatDate, periodKey, type Period } from "@/lib/period";
import { ESTADO_MES_1683_LABELS, estadoMes1683, getPagos1683 } from "@/lib/sunat-pago";
import { fechaVencimiento1683 } from "@/lib/sunat-vencimiento";
import { rentaRecibidaPorMes } from "@/lib/tax";
import { deletePago1683 } from "./pago-actions";
import { PagoForm } from "./pago-form";

export async function PagoSeccion({ period }: { period: Period }) {
  const { year, month } = period;
  const [estado, pagos, vencimiento, rentaTodosLosEdificios] = await Promise.all([
    estadoMes1683(year, month),
    getPagos1683(year, month),
    fechaVencimiento1683(year, month),
    rentaRecibidaPorMes(year, month),
  ]);
  const periodo = periodKey(period);

  const comparaciones = CURRENCIES.flatMap((currency) => {
    const deLaMoneda = pagos.filter((pago) => pago.currency === currency);
    if (deLaMoneda.length === 0) return [];
    const pagadoCents = deLaMoneda.reduce((sum, pago) => sum + pago.amountCents, 0);
    const estimadoCents =
      rentaTodosLosEdificios.find((moneda) => moneda.currency === currency)?.estimadoCents ?? 0;
    return [{ currency, pagadoCents, estimadoCents }];
  });

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Pago del 1683</h2>
      <p className="text-sm">
        Estado: <strong>{ESTADO_MES_1683_LABELS[estado]}</strong>
        {vencimiento && ` · vence el ${formatDate(vencimiento)}`}
      </p>

      {comparaciones.map(({ currency, pagadoCents, estimadoCents }) => (
        <p key={currency} className="text-sm tabular-nums">
          Pagado {formatMoney(pagadoCents, currency)} · Estimado{" "}
          {formatMoney(estimadoCents, currency)} · Diferencia{" "}
          {formatMoney(pagadoCents - estimadoCents, currency)}
        </p>
      ))}

      {pagos.map((pago) => (
        <div
          key={pago.id}
          className="flex flex-col gap-2 rounded-lg border border-black/10 px-4 py-3 text-sm dark:border-white/15"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="tabular-nums">
              {formatMoney(pago.amountCents, pago.currency as Currency)} · pagado el{" "}
              {formatDate(pago.paidAt)} · orden {pago.numeroOrden}
            </span>
            <form action={deletePago1683}>
              <input type="hidden" name="id" value={pago.id} />
              <button type="submit" className="text-rose-600 underline">
                Eliminar
              </button>
            </form>
          </div>
          <details>
            <summary className="cursor-pointer">Editar</summary>
            <div className="pt-3">
              <PagoForm
                key={pago.updatedAt.getTime()}
                pago={{
                  id: pago.id,
                  periodo,
                  currency: pago.currency,
                  amountCents: centsToAmount(pago.amountCents).toFixed(2),
                  paidAt: pago.paidAt.toISOString().slice(0, 10),
                  numeroOrden: pago.numeroOrden,
                }}
              />
            </div>
          </details>
        </div>
      ))}

      <PagoForm key={periodo} pago={{ periodo }} />
    </section>
  );
}

import type { Currency } from "@/lib/domain";
import type { ContextoGrupo } from "@/lib/grupo";
import { centsToAmount, formatMoney, formatMoneyCorto } from "@/lib/money";
import { formatDate, monthName, periodKey, type Period } from "@/lib/period";
import {
  compararConEstimado,
  diasParaVencer,
  estadoTarjeta,
  hoyEnLima,
  ESTADO_MES_1683_LABELS,
  estadoMes1683,
  getPagos1683,
} from "@/lib/sunat-pago";
import { fechaVencimiento1683 } from "@/lib/sunat-vencimiento";
import { rentaRecibidaPorMes, TASA_RENTA_1683_PORCENTAJE } from "@/lib/tax";
import { deletePago1683 } from "./pago-actions";
import { PagoForm, YaPagueForm } from "./pago-form";

function textoVencimiento(vencimiento: Date | null, ahora: Date): string {
  if (!vencimiento) return "sin fecha";
  const dias = diasParaVencer(vencimiento, ahora);
  const fecha = formatDate(vencimiento);
  if (dias === 0) return `vence hoy (${fecha})`;
  const unidad = Math.abs(dias) === 1 ? "dia" : "dias";
  return dias > 0
    ? `vence el ${fecha} (en ${dias} ${unidad})`
    : `vencio el ${fecha} (hace ${-dias} ${unidad})`;
}

export async function TarjetaMensual({ ctx, period }: { ctx: ContextoGrupo; period: Period }) {
  const { year, month } = period;
  const ahora = new Date();
  const [pagos, vencimiento, monedas] = await Promise.all([
    getPagos1683(ctx, year, month),
    fechaVencimiento1683(ctx, year, month),
    rentaRecibidaPorMes(ctx, year, month),
  ]);
  const mes = monthName(period);
  const periodo = periodKey(period);
  const hoy = hoyEnLima(ahora);

  const items = monedas
    .map((moneda) => ({
      moneda,
      pagos: pagos.filter((pago) => pago.currency === moneda.currency),
    }))
    .filter(({ moneda, pagos }) => moneda.estimadoCents > 0 || pagos.length > 0);

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-black/15 p-5 dark:border-white/20">
      {items.length === 0 && (
        <p className="text-lg font-semibold">
          No cobraste alquiler en {mes}: no hay nada que pagar
        </p>
      )}
      {items.map(({ moneda, pagos }) => {
        const { currency } = moneda;
        const estado = estadoTarjeta(moneda.estimadoCents, pagos);
        const pagadoCents = pagos.reduce((sum, pago) => sum + pago.amountCents, 0);
        const faltanteCents = Math.max(moneda.estimadoCents - pagadoCents, 0);
        return (
          <div key={currency} className="flex flex-col gap-2">
            {estado.tipo === "pagado" ? (
              <p className="text-xl font-semibold text-emerald-600">
                Pagado el {formatDate(estado.fecha)}
              </p>
            ) : (
              <p className="text-xl font-semibold">
                {estado.tipo === "parcial"
                  ? `Pagaste ${formatMoneyCorto(estado.pagadoCents, currency)} de ${formatMoneyCorto(moneda.estimadoCents, currency)}`
                  : `Paga ${formatMoneyCorto(moneda.estimadoCents, currency)} a SUNAT`}
              </p>
            )}
            <p className="text-sm">
              Formulario 1683 de {mes}: {textoVencimiento(vencimiento, ahora)}
            </p>
            <p className="text-sm text-black/60 dark:text-white/60">
              Es el {TASA_RENTA_1683_PORCENTAJE}% del alquiler que cobraste en {mes} ({formatMoneyCorto(moneda.baseCents, currency)}
              ). La garantia no cuenta.
            </p>
            {estado.tipo !== "pagado" && (
              <>
                <ol className="list-none text-sm">
                  <li>1. Paga el formulario 1683 en SUNAT Virtual (SOL) o en tu banco.</li>
                  <li>2. Vuelve y pulsa Ya pague.</li>
                </ol>
                <YaPagueForm
                  key={`${periodo}-${currency}-${pagos.length}`}
                  periodo={periodo}
                  currency={currency}
                  amountCents={centsToAmount(faltanteCents).toFixed(2)}
                  paidAt={hoy}
                />
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}

export async function PagoSeccion({ ctx, period }: { ctx: ContextoGrupo; period: Period }) {
  const { year, month } = period;
  const [estado, pagos, vencimiento, rentaTodosLosEdificios] = await Promise.all([
    estadoMes1683(ctx, year, month),
    getPagos1683(ctx, year, month),
    fechaVencimiento1683(ctx, year, month),
    rentaRecibidaPorMes(ctx, year, month),
  ]);
  const periodo = periodKey(period);

  const comparaciones = compararConEstimado(pagos, rentaTodosLosEdificios);

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Pago del 1683</h2>
      <p className="text-sm">
        Estado: <strong>{ESTADO_MES_1683_LABELS[estado]}</strong>
        {vencimiento && ` · vence el ${formatDate(vencimiento)}`}
      </p>

      {comparaciones.map(({ currency, pagadoCents, estimadoCents, diferenciaCents }) => (
        <p key={currency} className="text-sm tabular-nums">
          Pagado {formatMoney(pagadoCents, currency)} · Estimado (todos los edificios){" "}
          {formatMoney(estimadoCents, currency)} · Diferencia{" "}
          {formatMoney(diferenciaCents, currency)}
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

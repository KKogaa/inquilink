import type { ContextoGrupo } from "@/lib/grupo";
import { formatMoney } from "@/lib/money";
import { monthName, type Period } from "@/lib/period";
import { rentaPorContratoMes, type RentaContratosMoneda } from "@/lib/tax";

export async function Datos1683({
  ctx,
  period,
  propertyId,
}: {
  ctx: ContextoGrupo;
  period: Period;
  propertyId?: string;
}) {
  const monedas = await rentaPorContratoMes(ctx, period.year, period.month, { propertyId });

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Datos para el 1683</h2>
      <p className="text-sm text-black/60 dark:text-white/60">
        SUNAT pide un formulario por cada inmueble alquilado
      </p>
      {monedas.length === 0 && (
        <p className="text-sm">Ningun contrato cobro alquiler en {monthName(period)}.</p>
      )}
      {monedas.map((moneda) => (
        <TablaMoneda key={moneda.currency} moneda={moneda} />
      ))}
    </section>
  );
}

function TablaMoneda({ moneda }: { moneda: RentaContratosMoneda }) {
  const { currency, contratos } = moneda;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{currency}</h3>
      <div className="overflow-x-auto rounded-lg border border-black/10 dark:border-white/15">
        <table className="w-full text-left text-sm">
          <thead className="bg-black/[0.03] text-xs uppercase tracking-wide dark:bg-white/[0.06]">
            <tr>
              <th className="px-4 py-2 font-medium">Inquilino</th>
              <th className="px-4 py-2 font-medium">Documento</th>
              <th className="px-4 py-2 font-medium">Edificio / unidad</th>
              <th className="px-4 py-2 text-right font-medium">Alquiler cobrado</th>
              <th className="px-4 py-2 text-right font-medium">5%</th>
            </tr>
          </thead>
          <tbody>
            {contratos.map((contrato) => (
              <tr key={contrato.leaseId} className="border-t border-black/10 dark:border-white/15">
                <td className="px-4 py-3">{contrato.tenantName}</td>
                <td className="px-4 py-3">
                  {contrato.docNumber ? `${contrato.docType} ${contrato.docNumber}` : "Sin documento"}
                </td>
                <td className="px-4 py-3">
                  {contrato.propertyName} / {contrato.unitLabel}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {formatMoney(contrato.baseCents, currency)}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {formatMoney(contrato.estimadoCents, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {currency === "USD" && (
        <p className="text-sm text-amber-600">
          Montos en dolares; no se suman con los de soles.
        </p>
      )}
    </div>
  );
}

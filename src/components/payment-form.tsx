"use client";

import { useActionState } from "react";
import { registerPayment, type ActionResult } from "@/app/actions";
import { CURRENCIES, PAYMENT_METHODS, PAYMENT_METHOD_LABEL } from "@/lib/domain";

type LeaseOption = { id: string; label: string };
/** Los contratos se eligen agrupados por edificio para no confundir unidades homonimas. */
type LeaseGroup = { propertyName: string; leases: LeaseOption[] };

const FIELD =
  "w-full rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20";

async function submit(_state: ActionResult | null, formData: FormData) {
  return registerPayment(formData);
}

export function PaymentForm({
  groups,
  periodKey,
  today,
}: {
  groups: LeaseGroup[];
  periodKey: string;
  today: string;
}) {
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(submit, null);

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="period" value={periodKey} />

      <label className="sm:col-span-2 grid gap-1 text-sm">
        Contrato
        <select name="leaseId" required className={FIELD} defaultValue="">
          <option value="" disabled>
            Selecciona un contrato
          </option>
          {groups.map((group) => (
            <optgroup key={group.propertyName} label={group.propertyName}>
              {group.leases.map((lease) => (
                <option key={lease.id} value={lease.id}>
                  {lease.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      <label className="grid gap-1 text-sm">
        Fecha de pago
        <input type="date" name="paidAt" required defaultValue={today} className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Monto
        <input
          name="amount"
          required
          inputMode="decimal"
          placeholder="1200.00"
          className={FIELD}
        />
      </label>

      <label className="grid gap-1 text-sm">
        Moneda
        <select name="currency" className={FIELD} defaultValue="PEN">
          {CURRENCIES.map((currency) => (
            <option key={currency} value={currency}>
              {currency}
            </option>
          ))}
        </select>
      </label>

      <label className="grid gap-1 text-sm">
        Medio
        <select name="method" className={FIELD} defaultValue="TRANSFER">
          {PAYMENT_METHODS.map((method) => (
            <option key={method} value={method}>
              {PAYMENT_METHOD_LABEL[method]}
            </option>
          ))}
        </select>
      </label>

      <label className="sm:col-span-2 grid gap-1 text-sm">
        Referencia / voucher
        <input name="reference" placeholder="Opcional" className={FIELD} />
      </label>

      <div className="sm:col-span-2 flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
        >
          {pending ? "Guardando..." : "Registrar pago"}
        </button>
        {state?.ok === true && <span className="text-sm text-emerald-600">Pago registrado.</span>}
        {state?.ok === false && <span className="text-sm text-rose-600">{state.error}</span>}
      </div>
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { CURRENCIES } from "@/lib/domain";
import { savePago1683 } from "./pago-actions";

const FIELD =
  "rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20";

export type PagoValues = {
  id?: string;
  periodo: string;
  currency?: string;
  amountCents?: string;
  paidAt?: string;
  numeroOrden?: string;
};

export function YaPagueForm({
  periodo,
  currency,
  amountCents,
  paidAt,
}: {
  periodo: string;
  currency: string;
  amountCents: string;
  paidAt: string;
}) {
  const [estado, formAction, pending] = useActionState(savePago1683, null);
  const values: Partial<Record<string, string>> = estado?.ok === false ? estado.values : {};

  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      <input type="hidden" name="periodo" value={periodo} />
      <input type="hidden" name="currency" value={currency} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          Numero de orden de tu constancia
          <input name="numeroOrden" defaultValue={values.numeroOrden} className={FIELD} />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
        >
          {pending ? "Guardando..." : "Ya pague"}
        </button>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer">Corregir monto o fecha</summary>
        <div className="flex flex-wrap gap-3 pt-3">
          <label className="grid gap-1">
            Monto
            <input
              name="amountCents"
              inputMode="decimal"
              defaultValue={values.amountCents ?? amountCents}
              className={FIELD}
            />
          </label>
          <label className="grid gap-1">
            Fecha de pago
            <input
              type="date"
              name="paidAt"
              defaultValue={values.paidAt ?? paidAt}
              className={FIELD}
            />
          </label>
        </div>
      </details>
      {estado?.ok === false && (
        <span role="alert" className="text-sm text-rose-600">
          {estado.error}
        </span>
      )}
    </form>
  );
}

export function PagoForm({ pago }: { pago: PagoValues }) {
  const [estado, formAction, pending] = useActionState(savePago1683, null);
  // Tras un error se conserva lo escrito: React reinicia el formulario al terminar la action.
  const values: Partial<Record<string, string>> = estado?.ok === false ? estado.values : pago;

  return (
    <form action={formAction} noValidate className="flex flex-wrap items-end gap-3">
      {pago.id && <input type="hidden" name="id" value={pago.id} />}
      <label className="grid gap-1 text-sm">
        Periodo
        <input type="month" name="periodo" defaultValue={values.periodo} className={FIELD} />
      </label>
      <label className="grid gap-1 text-sm">
        Moneda
        <select
          key={values.currency}
          name="currency"
          defaultValue={values.currency ?? "PEN"}
          className={FIELD}
        >
          {CURRENCIES.map((currency) => (
            <option key={currency} value={currency}>
              {currency}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Monto
        <input
          name="amountCents"
          inputMode="decimal"
          defaultValue={values.amountCents}
          className={FIELD}
        />
      </label>
      <label className="grid gap-1 text-sm">
        Fecha de pago
        <input type="date" name="paidAt" defaultValue={values.paidAt} className={FIELD} />
      </label>
      <label className="grid gap-1 text-sm">
        Numero de orden o recibo
        <input name="numeroOrden" defaultValue={values.numeroOrden} className={FIELD} />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
      >
        {pending ? "Guardando..." : pago.id ? "Guardar cambios" : "Registrar pago"}
      </button>
      {estado?.ok === false && (
        <span role="alert" className="text-sm text-rose-600">
          {estado.error}
        </span>
      )}
      {estado?.ok && <span className="text-sm text-emerald-600">Guardado.</span>}
    </form>
  );
}

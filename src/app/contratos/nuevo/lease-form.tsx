"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { createLeaseAction, type CreateLeaseState } from "../actions";
import { CURRENCIES, PAYMENT_METHOD_LABEL, PAYMENT_METHODS } from "@/lib/domain";

type PropertyOptions = {
  id: string;
  name: string;
  units: { id: string; label: string }[];
  tenants: { id: string; fullName: string }[];
};

const FIELD =
  "rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20";

async function submit(_state: CreateLeaseState | null, formData: FormData) {
  return createLeaseAction(formData);
}

export function LeaseForm({ properties, today }: { properties: PropertyOptions[]; today: string }) {
  const [state, formAction, pending] = useActionState<CreateLeaseState | null, FormData>(
    submit,
    null,
  );

  // Con `action=` React vacia el formulario tras cada envio; asi un error no borra lo escrito.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">
        Unidad
        <select name="unitId" required className={FIELD} defaultValue="">
          <option value="" disabled>
            Selecciona una unidad
          </option>
          <PropertyGroups
            properties={properties}
            options={(property) => property.units.map((unit) => ({ id: unit.id, label: unit.label }))}
          />
        </select>
      </label>

      <label className="grid gap-1 text-sm">
        Inquilino
        <select name="tenantId" required className={FIELD} defaultValue="">
          <option value="" disabled>
            Selecciona un inquilino
          </option>
          <PropertyGroups
            properties={properties}
            options={(property) =>
              property.tenants.map((tenant) => ({ id: tenant.id, label: tenant.fullName }))
            }
          />
        </select>
      </label>

      <label className="grid gap-1 text-sm">
        Inicio
        <input type="date" name="startDate" required defaultValue={today} className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Fin (opcional)
        <input type="date" name="endDate" className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Alquiler mensual
        <input name="rent" required inputMode="decimal" placeholder="1800.00" className={FIELD} />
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
        Dia de vencimiento
        <input type="number" name="dueDay" required min={1} max={31} defaultValue={1} className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Fecha de firma
        <input type="date" name="signedAt" required defaultValue={today} className={FIELD} />
      </label>

      <div className="grid content-start gap-1 text-sm">
        <label className="grid gap-1">
          Garantia
          <input name="deposit" inputMode="decimal" placeholder="1800.00" className={FIELD} />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="depositReceived" defaultChecked />
          Garantia ya recibida
        </label>
      </div>

      <div className="grid content-start gap-1 text-sm">
        <label className="grid gap-1">
          Mes adelantado
          <input name="advance" inputMode="decimal" placeholder="1800.00" className={FIELD} />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="advancePaid" defaultChecked />
          Adelanto ya pagado
        </label>
      </div>

      <label className="grid gap-1 text-sm">
        Medio de pago
        <select name="method" className={FIELD} defaultValue="TRANSFER">
          {PAYMENT_METHODS.map((method) => (
            <option key={method} value={method}>
              {PAYMENT_METHOD_LABEL[method]}
            </option>
          ))}
        </select>
      </label>

      <div className="sm:col-span-2 flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
        >
          {pending ? "Guardando..." : "Crear contrato"}
        </button>
        {state && <span className="text-sm text-rose-600">{state.error}</span>}
      </div>
    </form>
  );
}

function PropertyGroups({
  properties,
  options,
}: {
  properties: PropertyOptions[];
  options: (property: PropertyOptions) => { id: string; label: string }[];
}) {
  return properties.map((property) => (
    <OptionGroup key={property.id} property={property.name} options={options(property)} />
  ));
}

function OptionGroup({
  property,
  options,
}: {
  property: string;
  options: { id: string; label: string }[];
}) {
  return (
    <optgroup label={property}>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label} — {property}
        </option>
      ))}
    </optgroup>
  );
}

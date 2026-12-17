"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { changeRentAction, type RentChangeState } from "./actions";
import { formatMoney } from "@/lib/money";

const FIELD =
  "rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20";
const BUTTON =
  "rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50";

async function submit(_state: RentChangeState | null, formData: FormData) {
  return changeRentAction(formData);
}

export function RentChangeForm({ leaseId }: { leaseId: string }) {
  const [state, formAction, pending] = useActionState<RentChangeState | null, FormData>(
    submit,
    null,
  );
  // Si se edita el mes o el monto, la lista de cargos mostrada deja de valer.
  const [edited, setEdited] = useState(false);
  const charges = state && "charges" in state && !edited ? state.charges : null;

  // Con `action=` React vacia el formulario tras cada envio; asi no se borra lo escrito.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { submitter } = event.nativeEvent as SubmitEvent;
    const formData = new FormData(event.currentTarget, submitter);
    setEdited(false);
    startTransition(() => formAction(formData));
  }

  return (
    <form
      action={formAction}
      onSubmit={handleSubmit}
      onChange={() => setEdited(true)}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="leaseId" value={leaseId} />

      <label className="grid gap-1 text-sm">
        Rige desde
        <input type="month" name="period" required placeholder="AAAA-MM" className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Nuevo alquiler mensual
        <input name="rent" required inputMode="decimal" placeholder="1800.00" className={FIELD} />
      </label>

      {charges && (
        <div role="alert" className="flex flex-col gap-2 text-sm">
          <p>Ya hay cargos generados desde ese mes:</p>
          <ul className="list-disc pl-5">
            {charges.map((charge) => (
              <li key={charge.period}>
                {charge.period}: {formatMoney(charge.amountCents, charge.currency)}
                {charge.hasPayments ? " (con pagos, no se modifica)" : " (sin pagos)"}
              </li>
            ))}
          </ul>
          <p>Quieres actualizar al nuevo monto los que no tienen pagos?</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {charges ? (
          <>
            <button type="submit" name="charges" value="keep" disabled={pending} className={BUTTON}>
              Guardar sin tocar los cargos
            </button>
            {charges.some((charge) => !charge.hasPayments) && (
              <button type="submit" name="charges" value="update" disabled={pending} className={BUTTON}>
                Guardar y actualizar los sin pagos
              </button>
            )}
          </>
        ) : (
          <button type="submit" disabled={pending} className={BUTTON}>
            {pending ? "Guardando..." : "Registrar cambio"}
          </button>
        )}
        <Link href={`/contratos/${leaseId}`} className="text-sm underline">
          Cancelar
        </Link>
        {state && "error" in state && (
          <span role="alert" className="text-sm text-rose-600">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}

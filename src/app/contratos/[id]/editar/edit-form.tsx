"use client";

import Link from "next/link";
import { startTransition, useActionState, type FormEvent } from "react";
import { updateLeaseAction } from "./actions";

const FIELD =
  "w-full rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20";

export type LeaseEditValues = {
  endDate: string;
  signedAt: string;
  dueDay: string;
  noticeDays: string;
  notes: string;
};

export function LeaseEditForm({ leaseId, initial }: { leaseId: string; initial: LeaseEditValues }) {
  const [state, formAction, pending] = useActionState(updateLeaseAction, null);
  const values = { ...initial, ...state?.values };

  // React limpia el formulario tras cada action; asi se conserva lo tecleado si hay error.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  }

  return (
    <form action={formAction} onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={leaseId} />

      <label className="grid gap-1 text-sm">
        Fin (opcional)
        <input type="date" name="endDate" defaultValue={values.endDate} className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Fecha de firma
        <input type="date" name="signedAt" defaultValue={values.signedAt} className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Dia de vencimiento
        <input
          type="number"
          name="dueDay"
          required
          min={1}
          max={31}
          defaultValue={values.dueDay}
          className={FIELD}
        />
        <span className="text-xs text-black/50 dark:text-white/50">
          Los cargos ya generados conservan su vencimiento.
        </span>
      </label>

      <label className="grid content-start gap-1 text-sm">
        Preaviso (dias)
        <input
          type="number"
          name="noticeDays"
          required
          min={0}
          defaultValue={values.noticeDays}
          className={FIELD}
        />
      </label>

      <label className="grid gap-1 text-sm sm:col-span-2">
        Notas
        <textarea name="notes" rows={3} defaultValue={values.notes} className={FIELD} />
      </label>

      <div className="flex items-center gap-3 sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
        >
          {pending ? "Guardando..." : "Guardar cambios"}
        </button>
        <Link href={`/contratos/${leaseId}`} className="text-sm underline">
          Cancelar
        </Link>
        {state && (
          <span role="alert" className="text-sm text-rose-600">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}

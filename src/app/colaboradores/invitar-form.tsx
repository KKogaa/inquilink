"use client";

import { useActionState } from "react";
import { invitar } from "./actions";
import type { InvitacionState } from "@/lib/colaboradores";

export function InvitarForm() {
  const [state, formAction, pending] = useActionState<InvitacionState | null, FormData>(
    invitar,
    null,
  );

  return (
    <form action={formAction} noValidate className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-64 flex-1 flex-col gap-1 text-sm">
        Correo del colaborador
        <input
          key={state?.ok ? "enviado" : "editando"}
          name="email"
          type="email"
          defaultValue={state?.ok ? "" : state?.email}
          className="w-full rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
      >
        {pending ? "Invitando..." : "Invitar"}
      </button>
      {state?.ok && <span className="text-sm text-emerald-600">Invitacion enviada.</span>}
      {state?.error && <span className="text-sm text-rose-600">{state.error}</span>}
    </form>
  );
}

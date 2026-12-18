"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { saveRuc } from "@/app/sunat/configuracion/actions";

export function AvisoRucForm() {
  const router = useRouter();
  const [estado, formAction, pending] = useActionState(saveRuc, null);

  useEffect(() => {
    if (estado?.ok) router.refresh();
  }, [estado, router]);

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input
        name="ruc"
        required
        inputMode="numeric"
        placeholder="RUC de 11 digitos"
        aria-label="RUC"
        className="rounded-md border border-black/15 bg-transparent px-2 py-1 text-sm dark:border-white/20"
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-foreground px-3 py-1 text-sm font-medium text-background disabled:opacity-50"
      >
        {pending ? "Guardando..." : "Guardar RUC"}
      </button>
      {estado && !estado.ok && <span className="text-rose-600">{estado.error}</span>}
    </form>
  );
}

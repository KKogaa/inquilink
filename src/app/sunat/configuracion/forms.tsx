"use client";

import { useActionState } from "react";
import { formatPeriod } from "@/lib/period";
import { MESES_DEL_ANIO, textoVencimiento } from "@/lib/sunat-calendario";
import { saveRuc, saveVencimientos, type ResultadoConfiguracion } from "./actions";

const FIELD =
  "rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20";
const BUTTON =
  "rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50";

function Resultado({ estado }: { estado: ResultadoConfiguracion | null }) {
  if (!estado) return null;
  if (!estado.ok) return <span className="text-sm text-rose-600">{estado.error}</span>;
  return <span className="text-sm text-emerald-600">Guardado.</span>;
}

export function RucForm({ ruc }: { ruc: string | null }) {
  const [estado, formAction, pending] = useActionState(saveRuc, null);

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm">
        RUC
        <input
          name="ruc"
          required
          inputMode="numeric"
          placeholder="11 digitos"
          defaultValue={ruc ?? ""}
          className={FIELD}
        />
      </label>
      <button type="submit" disabled={pending} className={BUTTON}>
        {pending ? "Guardando..." : "Guardar RUC"}
      </button>
      <Resultado estado={estado} />
    </form>
  );
}

export function VencimientosForm({
  anio,
  fechas,
  tieneRuc = false,
}: {
  anio: number;
  fechas: Partial<Record<number, Date>>;
  tieneRuc?: boolean;
}) {
  const [estado, formAction, pending] = useActionState(saveVencimientos, null);

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="anio" value={anio} />
      {MESES_DEL_ANIO.map((month) => (
        <label key={month} className="flex flex-wrap items-center gap-3 text-sm">
          <span className="w-40 capitalize">{formatPeriod({ year: anio, month })}</span>
          <input
            type="date"
            name={`mes-${month}`}
            defaultValue={fechas[month]?.toISOString().slice(0, 10) ?? ""}
            className={FIELD}
          />
          <span className="text-black/60 dark:text-white/60">
            {textoVencimiento(fechas[month] ?? null, { year: anio, tieneRuc })}
          </span>
        </label>
      ))}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={BUTTON}>
          {pending ? "Guardando..." : "Guardar fechas"}
        </button>
        <Resultado estado={estado} />
      </div>
    </form>
  );
}

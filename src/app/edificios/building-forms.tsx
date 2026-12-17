"use client";

import { useActionState } from "react";
import {
  createBuilding,
  deleteBuilding,
  updateBuilding,
  type BuildingFormState,
  type BuildingValues,
} from "./actions";

const FIELD =
  "w-full rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20";

export function BuildingForm({ building }: { building?: BuildingValues & { id: string } }) {
  const [state, formAction, pending] = useActionState<BuildingFormState | null, FormData>(
    building ? updateBuilding : createBuilding,
    null,
  );
  const values = state?.values ?? building;
  const submitLabel = building ? "Guardar cambios" : "Crear edificio";

  return (
    <form action={formAction} noValidate className="grid gap-3 sm:grid-cols-2">
      {building && <input type="hidden" name="id" value={building.id} />}

      <Field label="Nombre" errors={state?.fieldErrors?.name}>
        <input name="name" defaultValue={values?.name} className={FIELD} />
      </Field>
      <Field label="Direccion" errors={state?.fieldErrors?.address}>
        <input name="address" defaultValue={values?.address} className={FIELD} />
      </Field>
      <Field label="Distrito" errors={state?.fieldErrors?.district}>
        <input
          name="district"
          placeholder="Opcional"
          defaultValue={values?.district}
          className={FIELD}
        />
      </Field>
      <Field label="Notas" errors={state?.fieldErrors?.notes}>
        <textarea
          name="notes"
          rows={1}
          placeholder="Opcional"
          defaultValue={values?.notes}
          className={FIELD}
        />
      </Field>

      <div className="flex items-center gap-3 sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
        >
          {pending ? "Guardando..." : submitLabel}
        </button>
        {state?.ok && <span className="text-sm text-emerald-600">Edificio guardado.</span>}
        {state?.error && <span className="text-sm text-rose-600">{state.error}</span>}
      </div>
    </form>
  );
}

export function DeleteBuildingForm({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState<BuildingFormState | null, FormData>(
    deleteBuilding,
    null,
  );

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-rose-600/40 px-3 py-2 text-sm text-rose-600 disabled:opacity-50"
      >
        Eliminar edificio
      </button>
      {state?.error && (
        <span role="alert" className="text-sm text-rose-600">
          {state.error}
        </span>
      )}
    </form>
  );
}

function Field({
  label,
  errors,
  children,
}: {
  label: string;
  errors?: string[];
  children: React.ReactNode;
}) {
  return (
    <label className="grid content-start gap-1 text-sm">
      {label}
      {children}
      {errors && <span className="text-rose-600">{errors[0]}</span>}
    </label>
  );
}

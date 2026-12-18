"use client";

import { useActionState, useState } from "react";
import {
  bulkUnits,
  createUnit,
  deleteUnit,
  updateUnit,
  type BulkUnitsState,
  type BulkUnitsValues,
  type UnitFormState,
  type UnitValues,
} from "./actions";

const FIELD =
  "w-full rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20";

const INPUTS: { name: keyof UnitValues; label: string; inputMode?: "numeric" | "decimal" }[] = [
  { name: "label", label: "Nombre o numero" },
  { name: "floor", label: "Piso" },
  { name: "bedrooms", label: "Dormitorios", inputMode: "numeric" },
  { name: "area", label: "Area (m²)", inputMode: "decimal" },
  { name: "notes", label: "Notas" },
];

type UnitFormProps = { propertyId: string; unit?: UnitValues & { id: string } };

export function UnitForm({ propertyId, unit }: UnitFormProps) {
  const [state, formAction, pending] = useActionState<UnitFormState | null, FormData>(
    unit ? updateUnit : createUnit,
    null,
  );
  const values = state?.ok ? unit : (state?.values ?? unit);
  const submitLabel = unit ? "Guardar cambios" : "Agregar unidad";

  return (
    <form action={formAction} noValidate className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="propertyId" value={propertyId} />
      {unit && <input type="hidden" name="id" value={unit.id} />}

      {INPUTS.map(({ name, label, inputMode }) => (
        <label key={name} className="grid content-start gap-1 text-sm">
          {label}
          <input
            name={name}
            inputMode={inputMode}
            defaultValue={values?.[name]}
            className={FIELD}
          />
          {state?.fieldErrors?.[name] && (
            <span role="alert" className="text-rose-600">
              {state.fieldErrors[name][0]}
            </span>
          )}
        </label>
      ))}

      <div className="flex items-center gap-3 sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
        >
          {pending ? "Guardando..." : submitLabel}
        </button>
        {state?.ok && <span className="text-sm text-emerald-600">Unidad guardada.</span>}
        {state?.error && (
          <span role="alert" className="text-sm text-rose-600">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}

const BULK_INPUTS: { name: keyof BulkUnitsValues; label: string }[] = [
  { name: "desde", label: "Desde el piso" },
  { name: "hasta", label: "Hasta el piso" },
  { name: "porPiso", label: "Unidades por piso" },
];

export function BulkUnitsForm({ propertyId }: { propertyId: string }) {
  const [state, formAction, pending] = useActionState<BulkUnitsState | null, FormData>(
    bulkUnits,
    null,
  );
  const [editedAt, setEditedAt] = useState<BulkUnitsState | null>(null);
  const preview = editedAt === state ? undefined : state?.preview;
  const toCreate = preview?.filter((row) => !row.exists).length ?? 0;

  return (
    <form
      action={formAction}
      onChange={() => setEditedAt(state)}
      noValidate
      className="grid gap-3 sm:grid-cols-3"
    >
      <input type="hidden" name="propertyId" value={propertyId} />

      {BULK_INPUTS.map(({ name, label }) => (
        <label key={name} className="grid content-start gap-1 text-sm">
          {label}
          <input
            name={name}
            inputMode="numeric"
            defaultValue={state?.values?.[name]}
            className={FIELD}
          />
          {state?.fieldErrors?.[name] && (
            <span role="alert" className="text-rose-600">
              {state.fieldErrors[name][0]}
            </span>
          )}
        </label>
      ))}

      {preview && (
        <ul className="flex flex-wrap gap-2 text-sm sm:col-span-3" aria-label="Vista previa">
          {preview.map((row) => (
            <li
              key={row.label}
              className="rounded-md border border-black/15 px-2 py-1 dark:border-white/20"
            >
              {row.label} · Piso {row.floor}
              {row.exists && <span className="text-amber-600"> · ya existe</span>}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
        <button
          type="submit"
          name="intent"
          value="preview"
          disabled={pending}
          className="rounded-md border border-black/15 px-4 py-2 text-sm font-medium disabled:opacity-50 dark:border-white/20"
        >
          Ver vista previa
        </button>
        {preview && toCreate > 0 && (
          <button
            type="submit"
            name="intent"
            value="create"
            disabled={pending}
            className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
          >
            {pending ? "Creando..." : `Crear ${toCreate} unidades`}
          </button>
        )}
        {preview && toCreate === 0 && (
          <span className="text-sm">Todas las unidades ya existen.</span>
        )}
        {state?.summary && (
          <span className="text-sm text-emerald-600">
            {state.summary.created} unidades creadas
            {state.summary.skipped > 0 && `, ${state.summary.skipped} ya existian`}.
          </span>
        )}
        {state?.error && (
          <span role="alert" className="text-sm text-rose-600">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}

export function DeleteUnitForm({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState<UnitFormState | null, FormData>(
    deleteUnit,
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
        Eliminar unidad
      </button>
      {state?.error && (
        <span role="alert" className="text-sm text-rose-600">
          {state.error}
        </span>
      )}
    </form>
  );
}

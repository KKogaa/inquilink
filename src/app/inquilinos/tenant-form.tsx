"use client";

import Link from "next/link";
import { startTransition, useActionState, type FormEvent } from "react";
import { DOC_TYPES, DOC_TYPE_LABEL } from "@/lib/domain";
import { createTenantAction, deleteTenantAction, updateTenantAction } from "./actions";

const FIELD =
  "w-full rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20";

export type TenantValues = {
  propertyId: string;
  fullName: string;
  docType: string;
  docNumber: string;
  phone: string;
  email: string;
  notes: string;
};

/** Sin `tenantId` registra uno nuevo; con el, edita la ficha. */
export function TenantForm({
  tenantId,
  properties,
  initial,
}: {
  tenantId?: string;
  properties: { id: string; name: string }[];
  initial: TenantValues;
}) {
  const action = tenantId ? updateTenantAction : createTenantAction;
  const [state, formAction, pending] = useActionState(action, null);
  const values = { ...initial, ...state?.values };

  // React limpia el formulario tras cada action; asi se conserva lo tecleado si hay error.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  }

  return (
    <form action={formAction} onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      {tenantId && <input type="hidden" name="id" value={tenantId} />}
      {tenantId && <input type="hidden" name="propertyId" value={initial.propertyId} />}

      {!tenantId && (
        <label className="sm:col-span-2 grid gap-1 text-sm">
          Edificio
          <select name="propertyId" required className={FIELD} defaultValue={values.propertyId}>
            <option value="" disabled>
              Selecciona un edificio
            </option>
            {properties.map((property) => (
              <option key={property.id} value={property.id}>
                {property.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="sm:col-span-2 grid gap-1 text-sm">
        Nombre completo o razon social
        <input name="fullName" required defaultValue={values.fullName} className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Tipo de documento
        <select name="docType" className={FIELD} defaultValue={values.docType}>
          {DOC_TYPES.map((docType) => (
            <option key={docType} value={docType}>
              {DOC_TYPE_LABEL[docType]}
            </option>
          ))}
        </select>
      </label>

      <label className="grid gap-1 text-sm">
        Numero de documento
        <input name="docNumber" required defaultValue={values.docNumber} className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Telefono
        <input name="phone" type="tel" defaultValue={values.phone} className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Correo
        <input name="email" type="email" defaultValue={values.email} className={FIELD} />
      </label>

      <label className="sm:col-span-2 grid gap-1 text-sm">
        Notas
        <textarea name="notes" rows={3} defaultValue={values.notes} className={FIELD} />
      </label>

      <div className="sm:col-span-2 flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
        >
          {pending ? "Guardando..." : "Guardar inquilino"}
        </button>
        <Link href="/inquilinos" className="text-sm underline">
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

export function DeleteTenantForm({ tenantId, propertyId }: { tenantId: string; propertyId: string }) {
  const [state, formAction, pending] = useActionState(deleteTenantAction, null);

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (!window.confirm("Eliminar este inquilino?")) event.preventDefault();
      }}
      className="flex items-center gap-3"
    >
      <input type="hidden" name="id" value={tenantId} />
      <input type="hidden" name="propertyId" value={propertyId} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-rose-600 px-4 py-2 text-sm text-rose-600 disabled:opacity-50"
      >
        Eliminar inquilino
      </button>
      {state && (
        <span role="alert" className="text-sm text-rose-600">
          {state.error}
        </span>
      )}
    </form>
  );
}

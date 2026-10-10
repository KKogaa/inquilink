"use client";

import { useActionState } from "react";
import {
  registerDepositMovement,
  registerMoveOut,
  type ActionResult,
} from "@/app/actions";
import {
  DEPOSIT_MOVEMENT_TYPES,
  DEPOSIT_MOVEMENT_TYPE_LABEL,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABEL,
} from "@/lib/domain";

type LeaseOption = { id: string; label: string };
type LeaseGroup = { propertyName: string; leases: LeaseOption[] };

const FIELD =
  "w-full rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20";

function LeaseSelect({ groups }: { groups: LeaseGroup[] }) {
  return (
    <select name="leaseId" required className={FIELD} defaultValue="">
      <option value="" disabled>
        Selecciona un contrato
      </option>
      {groups.map((group) => (
        <optgroup key={group.propertyName} label={group.propertyName}>
          {group.leases.map((lease) => (
            <option key={lease.id} value={lease.id}>
              {lease.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function Result({ state, okText }: { state: ActionResult | null; okText: string }) {
  if (!state) return null;
  return state.ok ? (
    <span className="text-sm text-emerald-600">{okText}</span>
  ) : (
    <span className="text-sm text-rose-600">{state.error}</span>
  );
}

async function submitMovement(_state: ActionResult | null, formData: FormData) {
  return registerDepositMovement(formData);
}

/** La moneda no se elige: la garantia va siempre en la moneda del contrato. */
export function DepositMovementForm({ groups, today }: { groups: LeaseGroup[]; today: string }) {
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(
    submitMovement,
    null,
  );

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      <label className="sm:col-span-2 grid gap-1 text-sm">
        Contrato
        <LeaseSelect groups={groups} />
      </label>

      <label className="grid gap-1 text-sm">
        Movimiento
        <select name="type" className={FIELD} defaultValue="RECEIVED">
          {DEPOSIT_MOVEMENT_TYPES.map((type) => (
            <option key={type} value={type}>
              {DEPOSIT_MOVEMENT_TYPE_LABEL[type]}
            </option>
          ))}
        </select>
      </label>

      <label className="grid gap-1 text-sm">
        Fecha
        <input type="date" name="occurredAt" required defaultValue={today} className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Monto
        <input name="amount" required inputMode="decimal" placeholder="1800.00" className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Medio
        <select name="method" className={FIELD} defaultValue="TRANSFER">
          {PAYMENT_METHODS.map((method) => (
            <option key={method} value={method}>
              {PAYMENT_METHOD_LABEL[method]}
            </option>
          ))}
        </select>
      </label>

      <label className="grid gap-1 text-sm">
        Referencia / voucher
        <input name="reference" placeholder="Opcional" className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Motivo
        <input name="reason" placeholder="Ej. danos en la cocina" className={FIELD} />
      </label>

      <div className="sm:col-span-2 flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
        >
          {pending ? "Guardando..." : "Registrar movimiento"}
        </button>
        <Result state={state} okText="Movimiento registrado." />
      </div>
    </form>
  );
}

async function submitMoveOut(_state: ActionResult | null, formData: FormData) {
  return registerMoveOut(formData);
}

/** Cierra el contrato: con la fecha de salida y la del preaviso se decide la garantia. */
export function MoveOutForm({ groups, today }: { groups: LeaseGroup[]; today: string }) {
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(
    submitMoveOut,
    null,
  );

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      <label className="sm:col-span-2 grid gap-1 text-sm">
        Contrato
        <LeaseSelect groups={groups} />
      </label>

      <label className="grid gap-1 text-sm">
        Entrego la unidad
        <input type="date" name="movedOutAt" required defaultValue={today} className={FIELD} />
      </label>

      <label className="grid gap-1 text-sm">
        Fecha del preaviso
        <input type="date" name="noticeGivenAt" className={FIELD} />
      </label>

      <div className="sm:col-span-2 flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md border border-black/15 px-4 py-2 text-sm font-medium disabled:opacity-50 dark:border-white/20"
        >
          {pending ? "Guardando..." : "Registrar salida"}
        </button>
        <Result state={state} okText="Salida registrada." />
      </div>
    </form>
  );
}

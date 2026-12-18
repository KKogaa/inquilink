"use server";

import { revalidatePath } from "next/cache";
import { requireGrupo } from "@/lib/auth";
import {
  actualizarPago1683,
  eliminarPago1683,
  pagoSunatSchema,
  registrarPago1683,
} from "@/lib/sunat-pago";

export type ResultadoPago =
  | { ok: true }
  | { ok: false; error: string; values: Record<string, string> };

export async function savePago1683(
  _estado: ResultadoPago | null,
  formData: FormData,
): Promise<ResultadoPago> {
  const ctx = await requireGrupo();

  const values = Object.fromEntries([...formData].map(([name, value]) => [name, String(value)]));
  const pago = pagoSunatSchema.safeParse(values);
  if (!pago.success) return { ok: false, error: pago.error.issues[0].message, values };

  if (!values.id) {
    if (!(await registrarPago1683(ctx, pago.data))) {
      return { ok: false, error: "El edificio no existe", values };
    }
  } else if (!(await actualizarPago1683(ctx, values.id, pago.data))) {
    return { ok: false, error: "El pago no existe", values };
  }

  revalidatePath("/sunat");
  return { ok: true };
}

export async function deletePago1683(formData: FormData): Promise<void> {
  const ctx = await requireGrupo();
  await eliminarPago1683(ctx, String(formData.get("id")));
  revalidatePath("/sunat");
}

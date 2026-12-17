"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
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
  await requireOwner();

  const values = Object.fromEntries([...formData].map(([name, value]) => [name, String(value)]));
  const pago = pagoSunatSchema.safeParse(values);
  if (!pago.success) return { ok: false, error: pago.error.issues[0].message, values };

  if (!values.id) {
    await registrarPago1683(pago.data);
  } else if (!(await actualizarPago1683(values.id, pago.data))) {
    return { ok: false, error: "El pago no existe", values };
  }

  revalidatePath("/sunat");
  return { ok: true };
}

export async function deletePago1683(formData: FormData): Promise<void> {
  await requireOwner();
  await eliminarPago1683(String(formData.get("id")));
  revalidatePath("/sunat");
}

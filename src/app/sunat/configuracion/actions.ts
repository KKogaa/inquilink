"use server";

import { revalidatePath } from "next/cache";
import { requireGrupo } from "@/lib/auth";
import { anioSchema, fechaOpcionalSchema, MESES_DEL_ANIO, rucSchema } from "@/lib/sunat-calendario";
import { guardarRuc, reemplazarVencimientos } from "@/lib/sunat-vencimiento";

export type ResultadoConfiguracion = { ok: true } | { ok: false; error: string };

export async function saveRuc(
  _estado: ResultadoConfiguracion | null,
  formData: FormData,
): Promise<ResultadoConfiguracion> {
  const ctx = await requireGrupo();

  const ruc = rucSchema.safeParse(formData.get("ruc"));
  if (!ruc.success) return { ok: false, error: ruc.error.issues[0].message };

  await guardarRuc(ctx, ruc.data);
  revalidatePath("/sunat/configuracion");
  revalidatePath("/sunat");
  return { ok: true };
}

export async function saveVencimientos(
  _estado: ResultadoConfiguracion | null,
  formData: FormData,
): Promise<ResultadoConfiguracion> {
  const ctx = await requireGrupo();

  const anio = anioSchema.safeParse(formData.get("anio"));
  if (!anio.success) return { ok: false, error: "Anio invalido" };

  const fechas = MESES_DEL_ANIO.map((month) => ({
    month,
    fecha: fechaOpcionalSchema.safeParse(formData.get(`mes-${month}`)),
  }));
  if (fechas.some(({ fecha }) => !fecha.success)) return { ok: false, error: "Fecha invalida" };

  await reemplazarVencimientos(
    ctx,
    anio.data,
    fechas.map(({ month, fecha }) => ({ month, dueDate: fecha.data ?? null })),
  );
  revalidatePath("/sunat/configuracion");
  revalidatePath("/sunat");
  return { ok: true };
}

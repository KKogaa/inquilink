"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ContextoGrupo } from "@/lib/grupo";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import { recordRentChange, rentChangeSchema, type AffectedCharge } from "@/lib/renta-cambio";

export type RentChangeState = { error: string } | { charges: AffectedCharge[] };

export async function changeRentAction(formData: FormData): Promise<RentChangeState> {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return { error: error.message };
    throw error;
  }

  const parsed = rentChangeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos invalidos" };

  const result = await recordRentChange(ctx, parsed.data);
  if (result.status === "error") return { error: result.error };
  if (result.status === "confirm") return { charges: result.charges };

  revalidatePath("/");
  revalidatePath(`/contratos/${parsed.data.leaseId}`);
  redirect(`/contratos/${parsed.data.leaseId}`);
}

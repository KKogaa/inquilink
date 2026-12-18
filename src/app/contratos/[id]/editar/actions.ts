"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ContextoGrupo } from "@/lib/grupo";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import { leaseEditSchema, updateLeaseTerms } from "@/lib/contrato-editar";

export type LeaseEditState = { error: string; values: Record<string, string> } | null;

export async function updateLeaseAction(
  _state: LeaseEditState,
  formData: FormData,
): Promise<LeaseEditState> {
  const values = Object.fromEntries(formData) as Record<string, string>;
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return { error: error.message, values };
    throw error;
  }

  const parsed = leaseEditSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Datos invalidos", values };
  }

  const id = String(formData.get("id") ?? "");
  const result = await updateLeaseTerms(ctx, id, parsed.data);
  if (!result.ok) return { error: result.error, values };

  revalidatePath("/");
  revalidatePath(`/contratos/${id}`);
  redirect(`/contratos/${id}`);
}

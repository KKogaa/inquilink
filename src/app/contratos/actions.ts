"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import { newLeaseSchema } from "@/lib/contratos";
import { CrossPropertyLeaseError, LeaseOverlapError, RecursoNoExisteError } from "@/lib/domain";
import { startLease } from "@/lib/queries";

export type CreateLeaseState = { error: string };

export async function createLeaseAction(formData: FormData): Promise<CreateLeaseState> {
  let leaseId: string;
  try {
    const ctx = await requireGrupo();
    const parsed = newLeaseSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos invalidos" };
    ({ id: leaseId } = await startLease(ctx, parsed.data));
  } catch (error) {
    if (
      error instanceof UnauthorizedError ||
      error instanceof LeaseOverlapError ||
      error instanceof CrossPropertyLeaseError ||
      error instanceof RecursoNoExisteError
    ) {
      return { error: error.message };
    }
    throw error;
  }

  revalidatePath("/");
  redirect(`/contratos/${leaseId}`);
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner, UnauthorizedError } from "@/lib/auth";
import { newLeaseSchema } from "@/lib/contratos";
import { CrossPropertyLeaseError, LeaseOverlapError } from "@/lib/domain";
import { startLease } from "@/lib/queries";

export type CreateLeaseState = { error: string };

export async function createLeaseAction(formData: FormData): Promise<CreateLeaseState> {
  try {
    await requireOwner();
  } catch (error) {
    if (error instanceof UnauthorizedError) return { error: error.message };
    throw error;
  }

  const parsed = newLeaseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos invalidos" };

  let leaseId: string;
  try {
    ({ id: leaseId } = await startLease(parsed.data));
  } catch (error) {
    if (error instanceof LeaseOverlapError || error instanceof CrossPropertyLeaseError) {
      return { error: error.message };
    }
    throw error;
  }

  revalidatePath("/");
  redirect(`/contratos/${leaseId}`);
}

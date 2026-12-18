"use server";

import { revalidatePath } from "next/cache";
import { requireDueno, UnauthorizedError } from "@/lib/auth";
import { invitarColaborador, type InvitacionState } from "@/lib/colaboradores";

export async function invitar(
  _state: InvitacionState | null,
  formData: FormData,
): Promise<InvitacionState> {
  const email = String(formData.get("email") ?? "");
  let acceso;
  try {
    acceso = await requireDueno();
  } catch (error) {
    if (error instanceof UnauthorizedError) return { ok: false, error: error.message, email };
    throw error;
  }

  const result = await invitarColaborador({ email }, acceso.email);
  if (result.ok) revalidatePath("/colaboradores");
  return result;
}

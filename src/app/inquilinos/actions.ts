"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner, UnauthorizedError } from "@/lib/auth";
import { tenantSchema } from "@/lib/domain";
import { createTenant, deleteTenant, updateTenant, type TenantResult } from "@/lib/tenants";

/** `values` devuelve lo tecleado para no perderlo cuando hay un error. */
export type TenantFormState = { error: string; values: Record<string, string> } | null;

export async function createTenantAction(
  _state: TenantFormState,
  formData: FormData,
): Promise<TenantFormState> {
  const denied = await denialReason();
  if (denied) return failure(denied, formData);

  const propertyId = String(formData.get("propertyId") ?? "");
  if (!propertyId) return failure("Elige un edificio", formData);

  return save(formData, propertyId, (input) => createTenant(propertyId, input));
}

export async function updateTenantAction(
  _state: TenantFormState,
  formData: FormData,
): Promise<TenantFormState> {
  const denied = await denialReason();
  if (denied) return failure(denied, formData);

  const id = String(formData.get("id") ?? "");
  const propertyId = String(formData.get("propertyId") ?? "");
  return save(formData, propertyId, (input) => updateTenant(id, input));
}

export async function deleteTenantAction(
  _state: TenantFormState,
  formData: FormData,
): Promise<TenantFormState> {
  const denied = await denialReason();
  if (denied) return failure(denied, formData);

  const result = await deleteTenant(String(formData.get("id") ?? ""));
  if (!result.ok) return failure(result.error, formData);

  return finish(String(formData.get("propertyId") ?? ""));
}

async function save(
  formData: FormData,
  propertyId: string,
  write: (input: ReturnType<typeof tenantSchema.parse>) => Promise<TenantResult>,
): Promise<TenantFormState> {
  const parsed = tenantSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return failure(parsed.error.issues[0]?.message ?? "Datos invalidos", formData);
  }

  const result = await write(parsed.data);
  if (!result.ok) return failure(result.error, formData);

  return finish(propertyId);
}

/** La falta de sesion la resuelve auth.protect(); esto es solo la lista blanca. */
async function denialReason(): Promise<string | null> {
  try {
    await requireOwner();
    return null;
  } catch (error) {
    if (error instanceof UnauthorizedError) return error.message;
    throw error;
  }
}

function failure(error: string, formData: FormData): TenantFormState {
  return { error, values: Object.fromEntries(formData) as Record<string, string> };
}

function finish(propertyId: string): never {
  revalidatePath("/");
  revalidatePath("/inquilinos");
  redirect(propertyId ? `/inquilinos?edificio=${encodeURIComponent(propertyId)}` : "/inquilinos");
}

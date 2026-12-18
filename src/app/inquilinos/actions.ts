"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ContextoGrupo } from "@/lib/grupo";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import { tenantSchema } from "@/lib/domain";
import { createTenant, deleteTenant, updateTenant, type TenantResult } from "@/lib/tenants";

export type TenantFormState = { error: string; values: Record<string, string> } | null;

export async function createTenantAction(
  _state: TenantFormState,
  formData: FormData,
): Promise<TenantFormState> {
  const acceso = await accesoOMotivo();
  if ("motivo" in acceso) return failure(acceso.motivo, formData);

  const propertyId = String(formData.get("propertyId") ?? "");
  if (!propertyId) return failure("Elige un edificio", formData);

  return save(formData, propertyId, (input) => createTenant(acceso.ctx, propertyId, input));
}

export async function updateTenantAction(
  _state: TenantFormState,
  formData: FormData,
): Promise<TenantFormState> {
  const acceso = await accesoOMotivo();
  if ("motivo" in acceso) return failure(acceso.motivo, formData);

  const id = String(formData.get("id") ?? "");
  const propertyId = String(formData.get("propertyId") ?? "");
  return save(formData, propertyId, (input) => updateTenant(acceso.ctx, id, input));
}

export async function deleteTenantAction(
  _state: TenantFormState,
  formData: FormData,
): Promise<TenantFormState> {
  const acceso = await accesoOMotivo();
  if ("motivo" in acceso) return failure(acceso.motivo, formData);

  const result = await deleteTenant(acceso.ctx, String(formData.get("id") ?? ""));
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

async function accesoOMotivo(): Promise<{ ctx: ContextoGrupo } | { motivo: string }> {
  try {
    return { ctx: await requireGrupo() };
  } catch (error) {
    if (error instanceof UnauthorizedError) return { motivo: error.message };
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

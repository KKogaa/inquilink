"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import * as edificios from "@/lib/edificios";
import type { ContextoGrupo } from "@/lib/grupo";

export type BuildingValues = { name: string; address: string; district: string; notes: string };

export type BuildingFormState = {
  ok: boolean;
  error?: string;
  fieldErrors?: Partial<Record<keyof BuildingValues, string[]>>;
  /** Lo que se envio, para no perderlo cuando el formulario se reinicia tras un error. */
  values?: BuildingValues;
};

export async function createBuilding(
  _state: BuildingFormState | null,
  formData: FormData,
): Promise<BuildingFormState> {
  const acc = await acceso();
  if ("error" in acc) return { ok: false, error: acc.error, values: valuesFrom(formData) };

  const parsed = edificios.buildingSchema.safeParse(valuesFrom(formData));
  if (!parsed.success) return invalid(parsed.error, formData);

  await edificios.createBuilding(acc.ctx, parsed.data);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateBuilding(
  _state: BuildingFormState | null,
  formData: FormData,
): Promise<BuildingFormState> {
  const acc = await acceso();
  if ("error" in acc) return { ok: false, error: acc.error, values: valuesFrom(formData) };

  const parsed = edificios.buildingSchema.safeParse(valuesFrom(formData));
  if (!parsed.success) return invalid(parsed.error, formData);

  const saved = await edificios.updateBuilding(acc.ctx, String(formData.get("id")), parsed.data);
  if (!saved) return { ok: false, error: "El edificio no existe", values: valuesFrom(formData) };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteBuilding(
  _state: BuildingFormState | null,
  formData: FormData,
): Promise<BuildingFormState> {
  const acc = await acceso();
  if ("error" in acc) return { ok: false, error: acc.error };

  const result = await edificios.deleteBuilding(acc.ctx, String(formData.get("id")));
  if (!result.deleted) return { ok: false, error: result.reason };

  revalidatePath("/", "layout");
  redirect("/edificios");
}

async function acceso(): Promise<{ ctx: ContextoGrupo } | { error: string }> {
  try {
    return { ctx: await requireGrupo() };
  } catch (error) {
    if (error instanceof UnauthorizedError) return { error: error.message };
    throw error;
  }
}

function valuesFrom(formData: FormData): BuildingValues {
  const text = (field: keyof BuildingValues) => String(formData.get(field) ?? "");
  return {
    name: text("name"),
    address: text("address"),
    district: text("district"),
    notes: text("notes"),
  };
}

function invalid(error: z.ZodError<edificios.BuildingInput>, formData: FormData): BuildingFormState {
  return { ok: false, fieldErrors: z.flattenError(error).fieldErrors, values: valuesFrom(formData) };
}

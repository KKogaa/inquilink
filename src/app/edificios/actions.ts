"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOwner, UnauthorizedError } from "@/lib/auth";
import * as edificios from "@/lib/edificios";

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
  const denied = await ownerError();
  if (denied) return { ok: false, error: denied, values: valuesFrom(formData) };

  const parsed = edificios.buildingSchema.safeParse(valuesFrom(formData));
  if (!parsed.success) return invalid(parsed.error, formData);

  await edificios.createBuilding(parsed.data);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateBuilding(
  _state: BuildingFormState | null,
  formData: FormData,
): Promise<BuildingFormState> {
  const denied = await ownerError();
  if (denied) return { ok: false, error: denied, values: valuesFrom(formData) };

  const parsed = edificios.buildingSchema.safeParse(valuesFrom(formData));
  if (!parsed.success) return invalid(parsed.error, formData);

  const saved = await edificios.updateBuilding(String(formData.get("id")), parsed.data);
  if (!saved) return { ok: false, error: "El edificio no existe", values: valuesFrom(formData) };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteBuilding(
  _state: BuildingFormState | null,
  formData: FormData,
): Promise<BuildingFormState> {
  const denied = await ownerError();
  if (denied) return { ok: false, error: denied };

  const result = await edificios.deleteBuilding(String(formData.get("id")));
  if (!result.deleted) return { ok: false, error: result.reason };

  revalidatePath("/", "layout");
  redirect("/edificios");
}

async function ownerError(): Promise<string | null> {
  try {
    await requireOwner();
    return null;
  } catch (error) {
    if (error instanceof UnauthorizedError) return error.message;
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

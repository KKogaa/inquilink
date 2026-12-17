"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner, UnauthorizedError } from "@/lib/auth";
import * as unidades from "@/lib/unidades";

export type UnitValues = Record<keyof unidades.UnitInput, string>;

export type UnitFormState = {
  ok: boolean;
  error?: string;
  fieldErrors?: Partial<Record<keyof UnitValues, string[]>>;
  /** Lo que se envio, para no perderlo cuando el formulario se reinicia tras un error. */
  values?: UnitValues;
};

export async function createUnit(
  _state: UnitFormState | null,
  formData: FormData,
): Promise<UnitFormState> {
  const propertyId = String(formData.get("propertyId") ?? "");
  return save(formData, (input) => unidades.createUnit(propertyId, input));
}

export async function updateUnit(
  _state: UnitFormState | null,
  formData: FormData,
): Promise<UnitFormState> {
  const id = String(formData.get("id") ?? "");
  return save(formData, (input) => unidades.updateUnit(id, input));
}

export async function deleteUnit(
  _state: UnitFormState | null,
  formData: FormData,
): Promise<UnitFormState> {
  const denied = await ownerError();
  if (denied) return { ok: false, error: denied };

  const result = await unidades.deleteUnit(String(formData.get("id") ?? ""));
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/", "layout");
  return { ok: true };
}

async function save(
  formData: FormData,
  write: (input: unidades.UnitInput) => Promise<unidades.UnitResult>,
): Promise<UnitFormState> {
  const values = valuesFrom(formData);
  const denied = await ownerError();
  if (denied) return { ok: false, error: denied, values };

  const parsed = unidades.unitSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors, values };
  }

  const result = await write(parsed.data);
  if (!result.ok) {
    return result.field
      ? { ok: false, fieldErrors: { [result.field]: [result.error] }, values }
      : { ok: false, error: result.error, values };
  }

  revalidatePath("/", "layout");
  return { ok: true };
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

function valuesFrom(formData: FormData): UnitValues {
  const text = (field: keyof UnitValues) => String(formData.get(field) ?? "");
  return {
    label: text("label"),
    floor: text("floor"),
    bedrooms: text("bedrooms"),
    area: text("area"),
    notes: text("notes"),
  };
}

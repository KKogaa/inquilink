"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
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
  return save(formData, (ctx, input) => unidades.createUnit(ctx, propertyId, input));
}

export async function updateUnit(
  _state: UnitFormState | null,
  formData: FormData,
): Promise<UnitFormState> {
  const id = String(formData.get("id") ?? "");
  return save(formData, (ctx, input) => unidades.updateUnit(ctx, id, input));
}

export async function deleteUnit(
  _state: UnitFormState | null,
  formData: FormData,
): Promise<UnitFormState> {
  const acc = await acceso();
  if ("error" in acc) return { ok: false, error: acc.error };

  const result = await unidades.deleteUnit(acc.ctx, String(formData.get("id") ?? ""));
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/", "layout");
  return { ok: true };
}

export type BulkUnitsValues = { desde: string; hasta: string; porPiso: string };

export type BulkUnitsState = {
  ok: boolean;
  error?: string;
  fieldErrors?: Partial<Record<keyof BulkUnitsValues, string[]>>;
  values?: BulkUnitsValues;
  preview?: unidades.BulkUnitRow[];
  summary?: { created: number; skipped: number };
};

export async function bulkUnits(
  _state: BulkUnitsState | null,
  formData: FormData,
): Promise<BulkUnitsState> {
  const text = (field: string) => String(formData.get(field) ?? "");
  const values = { desde: text("desde"), hasta: text("hasta"), porPiso: text("porPiso") };
  const acc = await acceso();
  if ("error" in acc) return { ok: false, error: acc.error, values };

  const parsed = unidades.bulkUnitsSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors, values };
  }

  const propertyId = text("propertyId");
  if (text("intent") !== "create") {
    const preview = await unidades.previewUnitsBulk(acc.ctx, propertyId, parsed.data);
    return preview ? { ok: true, values, preview } : { ok: false, error: "El edificio no existe", values };
  }

  const result = await unidades.createUnitsBulk(acc.ctx, propertyId, parsed.data);
  if (!result.ok) return { ok: false, error: result.error, values };

  revalidatePath("/", "layout");
  return { ok: true, summary: { created: result.created, skipped: result.skipped } };
}

async function save(
  formData: FormData,
  write: (ctx: ContextoGrupo, input: unidades.UnitInput) => Promise<unidades.UnitResult>,
): Promise<UnitFormState> {
  const values = valuesFrom(formData);
  const acc = await acceso();
  if ("error" in acc) return { ok: false, error: acc.error, values };

  const parsed = unidades.unitSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors, values };
  }

  const result = await write(acc.ctx, parsed.data);
  if (!result.ok) {
    return result.field
      ? { ok: false, fieldErrors: { [result.field]: [result.error] }, values }
      : { ok: false, error: result.error, values };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

async function acceso(): Promise<{ ctx: ContextoGrupo } | { error: string }> {
  try {
    return { ctx: await requireGrupo() };
  } catch (error) {
    if (error instanceof UnauthorizedError) return { error: error.message };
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

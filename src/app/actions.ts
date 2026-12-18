"use server";

import { revalidatePath } from "next/cache";
import { requireOwner, UnauthorizedError } from "@/lib/auth";
import { movimientoGarantiaSchema, guardarMovimientoGarantia, prepararMovimientoGarantia } from "@/lib/garantia";
import { guardarPago, pagoSchema, prepararPago } from "@/lib/pagos";
import { parsePeriodKey } from "@/lib/period";
import { generateRentCharges } from "@/lib/queries";
import { guardarSalida, prepararSalida, salidaSchema } from "@/lib/salida";

export type ActionResult = { ok: true } | { ok: false; error: string };

export async function registerPayment(formData: FormData): Promise<ActionResult> {
  try {
    await requireOwner();
  } catch (error) {
    // La falta de sesion la resuelve auth.protect(); esto es solo la lista blanca.
    if (error instanceof UnauthorizedError) return { ok: false, error: error.message };
    throw error;
  }

  const parsed = pagoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos invalidos" };
  }

  const pago = await prepararPago(parsed.data);
  if (!pago.ok) return pago;

  await guardarPago(pago.valor);
  revalidatePath("/");
  return { ok: true };
}

/** Invocada directamente desde un <form>, por eso no devuelve valor. */
export async function generateChargesForPeriod(formData: FormData): Promise<void> {
  await requireOwner();

  const period = parsePeriodKey(String(formData.get("period") ?? ""));
  if (!period) return;

  // Sin propertyId genera los cargos de todos los edificios.
  const propertyId = String(formData.get("propertyId") ?? "") || undefined;

  await generateRentCharges(period, { propertyId });
  revalidatePath("/");
}

/**
 * Registra un movimiento de la garantia: recibida a la firma, devuelta al salir,
 * o retenida. No toca la cobranza del mes: la garantia nunca fue ingreso.
 */
export async function registerDepositMovement(formData: FormData): Promise<ActionResult> {
  try {
    await requireOwner();
  } catch (error) {
    if (error instanceof UnauthorizedError) return { ok: false, error: error.message };
    throw error;
  }

  const parsed = movimientoGarantiaSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos invalidos" };
  }

  const movimiento = await prepararMovimientoGarantia(parsed.data);
  if (!movimiento.ok) return movimiento;

  await guardarMovimientoGarantia(movimiento.valor);
  revalidatePath("/");
  return { ok: true };
}

/**
 * Cierra el contrato con la fecha de entrega de la unidad y la del preaviso.
 * Con esas dos fechas se decide si la garantia se devuelve o se retiene.
 */
export async function registerMoveOut(formData: FormData): Promise<ActionResult> {
  try {
    await requireOwner();
  } catch (error) {
    if (error instanceof UnauthorizedError) return { ok: false, error: error.message };
    throw error;
  }

  const parsed = salidaSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos invalidos" };
  }

  const salida = await prepararSalida(parsed.data);
  if (!salida.ok) return salida;

  await guardarSalida(salida.valor);
  revalidatePath("/");
  return { ok: true };
}

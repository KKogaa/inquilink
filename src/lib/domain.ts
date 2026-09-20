import { z } from "zod";

export const CURRENCIES = ["PEN", "USD"] as const;
export const DOC_TYPES = ["DNI", "CE", "PASAPORTE", "RUC"] as const;
export const LEASE_STATUSES = ["ACTIVE", "ENDED", "PENDING"] as const;
export const CHARGE_TYPES = ["RENT", "MAINTENANCE", "UTILITIES", "LATE_FEE", "OTHER"] as const;
export const PAYMENT_METHODS = ["CASH", "TRANSFER", "YAPE", "PLIN", "DEPOSIT", "OTHER"] as const;

export type Currency = (typeof CURRENCIES)[number];
export type DocType = (typeof DOC_TYPES)[number];
export type LeaseStatus = (typeof LEASE_STATUSES)[number];
export type ChargeType = (typeof CHARGE_TYPES)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const currencySchema = z.enum(CURRENCIES);
export const docTypeSchema = z.enum(DOC_TYPES);
export const leaseStatusSchema = z.enum(LEASE_STATUSES);
export const chargeTypeSchema = z.enum(CHARGE_TYPES);
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

/** Estado de cobranza de un cargo, derivado de los pagos registrados. */
export type ChargeStatus = "PAID" | "PARTIAL" | "PENDING" | "OVERDUE";

export function chargeStatus(
  amountCents: number,
  paidCents: number,
  dueDate: Date,
  today: Date = new Date(),
): ChargeStatus {
  if (paidCents >= amountCents) return "PAID";
  if (dueDate < today) return "OVERDUE";
  if (paidCents > 0) return "PARTIAL";
  return "PENDING";
}

export const CHARGE_STATUS_LABEL: Record<ChargeStatus, string> = {
  PAID: "Pagado",
  PARTIAL: "Parcial",
  PENDING: "Pendiente",
  OVERDUE: "Vencido",
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Efectivo",
  TRANSFER: "Transferencia",
  YAPE: "Yape",
  PLIN: "Plin",
  DEPOSIT: "Deposito",
  OTHER: "Otro",
};

export const CHARGE_TYPE_LABEL: Record<ChargeType, string> = {
  RENT: "Alquiler",
  MAINTENANCE: "Mantenimiento",
  UTILITIES: "Servicios",
  LATE_FEE: "Mora",
  OTHER: "Otro",
};

/** Un contrato solo puede unir una unidad y un inquilino del mismo edificio. */
export class CrossPropertyLeaseError extends Error {
  constructor(unitProperty: string, tenantProperty: string) {
    super(
      `El inquilino pertenece al edificio ${tenantProperty} y la unidad al edificio ${unitProperty}. ` +
        "Registra al inquilino en el edificio de la unidad.",
    );
    this.name = "CrossPropertyLeaseError";
  }
}

export function assertSameProperty(unitPropertyId: string, tenantPropertyId: string): void {
  if (unitPropertyId !== tenantPropertyId) {
    throw new CrossPropertyLeaseError(unitPropertyId, tenantPropertyId);
  }
}

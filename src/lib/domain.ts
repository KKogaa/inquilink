import { z } from "zod";
import { formatDate, type Period } from "./period";

export const CURRENCIES = ["PEN", "USD"] as const;
export const ROLES = ["OWNER", "COLABORADOR"] as const;
export const DOC_TYPES = ["DNI", "CE", "PASAPORTE", "RUC"] as const;
export const LEASE_STATUSES = ["ACTIVE", "ENDED", "PENDING"] as const;
export const CHARGE_TYPES = ["RENT", "MAINTENANCE", "UTILITIES", "LATE_FEE", "OTHER"] as const;
// Ojo: DEPOSIT aqui es "deposito bancario" (como llego la plata), nada que ver
// con la garantia, que se lleva en DepositMovement.
export const PAYMENT_METHODS = ["CASH", "TRANSFER", "YAPE", "PLIN", "DEPOSIT", "OTHER"] as const;
/** Movimientos de la garantia: recibida, devuelta al inquilino, o retenida por el dueno. */
export const DEPOSIT_MOVEMENT_TYPES = ["RECEIVED", "REFUNDED", "RETAINED"] as const;

export const REPAIR_STATUSES = ["REPORTED", "IN_PROGRESS", "RESOLVED", "CANCELLED"] as const;
export const REPAIR_CATEGORIES = ["PLUMBING", "ELECTRICAL", "PAINT", "APPLIANCE", "STRUCTURAL", "OTHER"] as const;
export const REPAIR_PRIORITIES = ["LOW", "NORMAL", "URGENT"] as const;
/** Quien paga la reparacion: el dueno o el inquilino. */
export const REPAIR_PAYERS = ["OWNER", "TENANT"] as const;

export type Currency = (typeof CURRENCIES)[number];
export type RepairStatus = (typeof REPAIR_STATUSES)[number];
export type RepairCategory = (typeof REPAIR_CATEGORIES)[number];
export type RepairPriority = (typeof REPAIR_PRIORITIES)[number];
export type RepairPayer = (typeof REPAIR_PAYERS)[number];
export type Rol = (typeof ROLES)[number];
export type DocType = (typeof DOC_TYPES)[number];
export type LeaseStatus = (typeof LEASE_STATUSES)[number];
export type ChargeType = (typeof CHARGE_TYPES)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type DepositMovementType = (typeof DEPOSIT_MOVEMENT_TYPES)[number];

export const currencySchema = z.enum(CURRENCIES);
export const rolSchema = z.enum(ROLES);
export const docTypeSchema = z.enum(DOC_TYPES);
export const leaseStatusSchema = z.enum(LEASE_STATUSES);
export const chargeTypeSchema = z.enum(CHARGE_TYPES);
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export const depositMovementTypeSchema = z.enum(DEPOSIT_MOVEMENT_TYPES);
export const repairStatusSchema = z.enum(REPAIR_STATUSES);
export const repairCategorySchema = z.enum(REPAIR_CATEGORIES);
export const repairPrioritySchema = z.enum(REPAIR_PRIORITIES);
export const repairPayerSchema = z.enum(REPAIR_PAYERS);

export const REPAIR_STATUS_LABEL: Record<RepairStatus, string> = {
  REPORTED: "Reportada",
  IN_PROGRESS: "En curso",
  RESOLVED: "Resuelta",
  CANCELLED: "Cancelada",
};

export const REPAIR_CATEGORY_LABEL: Record<RepairCategory, string> = {
  PLUMBING: "Gasfiteria",
  ELECTRICAL: "Electricidad",
  PAINT: "Pintura",
  APPLIANCE: "Electrodomestico",
  STRUCTURAL: "Estructural",
  OTHER: "Otro",
};

export const REPAIR_PRIORITY_LABEL: Record<RepairPriority, string> = {
  LOW: "Baja",
  NORMAL: "Normal",
  URGENT: "Urgente",
};

export const REPAIR_PAYER_LABEL: Record<RepairPayer, string> = {
  OWNER: "Propietario",
  TENANT: "Inquilino",
};

export function chargePaidCents(charge: {
  currency: string;
  payments: { currency: string; amountCents: number }[];
}): number {
  return charge.payments
    .filter((payment) => payment.currency === charge.currency)
    .reduce((sum, payment) => sum + payment.amountCents, 0);
}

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

export const ROL_LABELS: Record<Rol, string> = {
  OWNER: "Propietario",
  COLABORADOR: "Colaborador",
};

export const LEASE_STATUS_LABEL: Record<LeaseStatus, string> = {
  ACTIVE: "Activo",
  ENDED: "Terminado",
  PENDING: "Pendiente",
};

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

export const DEPOSIT_MOVEMENT_TYPE_LABEL: Record<DepositMovementType, string> = {
  RECEIVED: "Recibida",
  REFUNDED: "Devuelta",
  RETAINED: "Retenida",
};

/** Saldo de garantia en custodia: lo recibido menos lo devuelto y lo retenido. */
export function depositHeldCents(
  movements: { type: string; amountCents: number }[],
): number {
  return movements.reduce(
    (sum, movement) => (movement.type === "RECEIVED" ? sum + movement.amountCents : sum - movement.amountCents),
    0,
  );
}

/**
 * Estado de la garantia de un contrato.
 * - NOT_AGREED: el contrato no pacto garantia.
 * - PENDING: pactada pero todavia no la entregan.
 * - PARTIAL: entregaron menos de lo pactado.
 * - HELD: esta completa y en custodia.
 * - TO_SETTLE: el inquilino ya se fue y queda saldo por devolver o retener.
 * - SETTLED: el inquilino se fue y la garantia ya no tiene saldo.
 */
export type DepositState = "NOT_AGREED" | "PENDING" | "PARTIAL" | "HELD" | "TO_SETTLE" | "SETTLED";

export const DEPOSIT_STATE_LABEL: Record<DepositState, string> = {
  NOT_AGREED: "Sin garantia",
  PENDING: "Por recibir",
  PARTIAL: "Incompleta",
  HELD: "En custodia",
  TO_SETTLE: "Por liquidar",
  SETTLED: "Liquidada",
};

export function depositState(input: {
  agreedCents: number;
  heldCents: number;
  movedOut: boolean;
}): DepositState {
  if (input.movedOut) return input.heldCents > 0 ? "TO_SETTLE" : "SETTLED";
  if (input.agreedCents <= 0) return "NOT_AGREED";
  if (input.heldCents <= 0) return "PENDING";
  return input.heldCents < input.agreedCents ? "PARTIAL" : "HELD";
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * "Se fue en su fecha": la garantia se devuelve solo si el inquilino cumplio el
 * plazo del contrato y aviso con el preaviso pactado. Irse antes de tiempo o sin
 * avisar es, justamente, el caso en que la garantia cubre al dueno.
 */
export function leftOnTime(input: {
  endDate: Date | null;
  noticeDays: number;
  noticeGivenAt: Date | null;
  movedOutAt: Date | null;
}): { onTime: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!input.movedOutAt) return { onTime: false, reasons: ["Todavia no entrega la unidad"] };

  // Salir despues del fin pactado no es incumplimiento del inquilino.
  if (input.endDate && input.movedOutAt < input.endDate) {
    reasons.push("Se fue antes del fin del contrato");
  }

  if (input.noticeDays > 0) {
    if (!input.noticeGivenAt) {
      reasons.push(`Sin preaviso registrado (se pactaron ${input.noticeDays} dias)`);
    } else {
      const days = Math.floor((input.movedOutAt.getTime() - input.noticeGivenAt.getTime()) / DAY_MS);
      if (days < input.noticeDays) {
        reasons.push(`Aviso con ${days} dias de anticipacion y se pactaron ${input.noticeDays}`);
      }
    }
  }

  return { onTime: reasons.length === 0, reasons };
}

/**
 * Sugerencia de liquidacion de la garantia al salir el inquilino. Es solo una
 * propuesta: lo que vale es el movimiento que el dueno registre, porque puede
 * condonar la deuda o descontar danos que el sistema no conoce.
 */
export type DepositSettlement = {
  onTime: boolean;
  heldCents: number;
  debtCents: number;
  refundCents: number;
  retainCents: number;
  reasons: string[];
};

export function depositSettlement(input: {
  heldCents: number;
  debtCents: number;
  endDate: Date | null;
  noticeDays: number;
  noticeGivenAt: Date | null;
  movedOutAt: Date | null;
}): DepositSettlement {
  const { onTime, reasons } = leftOnTime(input);
  const debtCents = Math.max(0, input.debtCents);
  const notes = [...reasons];

  // Fuera de fecha la garantia queda retenida; en fecha se devuelve lo que sobre
  // despues de cubrir la deuda pendiente.
  let refundCents = 0;
  if (onTime) {
    refundCents = Math.max(0, input.heldCents - debtCents);
    if (debtCents > 0) {
      notes.push("Se descuenta la deuda pendiente de alquiler");
    }
  }

  return {
    onTime,
    heldCents: input.heldCents,
    debtCents,
    refundCents,
    retainCents: input.heldCents - refundCents,
    reasons: notes,
  };
}

export const DOC_TYPE_LABEL: Record<DocType, string> = {
  DNI: "DNI",
  CE: "Carne de extranjeria",
  PASAPORTE: "Pasaporte",
  RUC: "RUC",
};

const DOC_NUMBER_FORMAT: Partial<Record<DocType, { pattern: RegExp; message: string }>> = {
  DNI: { pattern: /^\d{8}$/, message: "El DNI debe tener 8 digitos" },
  RUC: { pattern: /^\d{11}$/, message: "El RUC debe tener 11 digitos" },
};

export const tenantSchema = z
  .object({
    fullName: z.string().trim().min(1, "Ingresa el nombre completo"),
    docType: z.enum(DOC_TYPES, "Elige un tipo de documento"),
    docNumber: z.string().trim().toUpperCase().min(1, "Ingresa el numero de documento"),
    phone: z.string().trim().default(""),
    email: z
      .string()
      .trim()
      .default("")
      .refine((value) => value === "" || z.email().safeParse(value).success, "El correo no es valido"),
    notes: z.string().trim().default(""),
  })
  .superRefine(({ docType, docNumber }, ctx) => {
    const format = DOC_NUMBER_FORMAT[docType];
    if (format && !format.pattern.test(docNumber)) {
      ctx.addIssue({ code: "custom", path: ["docNumber"], message: format.message });
    }
  });

export type TenantInput = z.infer<typeof tenantSchema>;

/** Un contrato solo puede unir una unidad y un inquilino del mismo edificio. */
export class CrossPropertyLeaseError extends Error {
  constructor() {
    super(
      "El inquilino y la unidad son de edificios distintos. " +
        "Registra al inquilino en el edificio de la unidad.",
    );
    this.name = "CrossPropertyLeaseError";
  }
}

export function assertSameProperty(unitPropertyId: string, tenantPropertyId: string): void {
  if (unitPropertyId !== tenantPropertyId) {
    throw new CrossPropertyLeaseError();
  }
}

export type LeaseDates = { startDate: Date; endDate: Date | null };

export function leaseDatesOverlap(a: LeaseDates, b: LeaseDates): boolean {
  return (
    (a.endDate === null || b.startDate <= a.endDate) &&
    (b.endDate === null || a.startDate <= b.endDate)
  );
}

export class RecursoNoExisteError extends Error {}

export class LeaseOverlapError extends Error {
  constructor(existing: LeaseDates & { tenantName: string }) {
    const until = existing.endDate ? `al ${formatDate(existing.endDate)}` : "sin fecha de fin";
    super(
      `La unidad ya tiene un contrato activo en esas fechas: el de ${existing.tenantName} ` +
        `(del ${formatDate(existing.startDate)} ${until}).`,
    );
    this.name = "LeaseOverlapError";
  }
}

export type Resultado<T> = { ok: true; valor: T } | { ok: false; error: string };

export type RentTerms = {
  rentCents: number;
  rentChanges: { effectiveYear: number; effectiveMonth: number; rentCents: number }[];
};

/** Alquiler de un periodo: el ultimo cambio que ya rige, o el inicial del contrato. */
export function rentaVigente(lease: RentTerms, period: Period): number {
  const month = (year: number, monthOfYear: number) => year * 12 + monthOfYear;
  const target = month(period.year, period.month);
  const [latest] = lease.rentChanges
    .filter((change) => month(change.effectiveYear, change.effectiveMonth) <= target)
    .sort((a, b) => month(b.effectiveYear, b.effectiveMonth) - month(a.effectiveYear, a.effectiveMonth));
  return latest?.rentCents ?? lease.rentCents;
}

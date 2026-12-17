import { z } from "zod";
import { CHARGE_TYPE_LABEL, PAYMENT_METHOD_LABEL, chargeTypeSchema, currencySchema, paymentMethodSchema } from "./domain";
import { periodKey } from "./period";

export const anioSchema = z.string().regex(/^[1-9]\d{3}$/).transform(Number);

export type PagoAnual = {
  paidAt: Date;
  amountCents: number;
  currency: string;
  method: string;
  reference: string | null;
  charge: { type: string; periodYear: number; periodMonth: number } | null;
  lease: {
    unit: { label: string; property: { name: string } };
    tenant: { fullName: string; docType: string; docNumber: string | null };
  };
};

export function rangoDelAnio(anio: number): { gte: Date; lt: Date } {
  return { gte: new Date(Date.UTC(anio, 0, 1)), lt: new Date(Date.UTC(anio + 1, 0, 1)) };
}

const ENCABEZADO = [
  "Fecha de pago",
  "Edificio",
  "Unidad",
  "Inquilino",
  "Documento",
  "Tipo de cargo",
  "Periodo",
  "Monto",
  "Moneda",
  "Metodo",
  "Referencia",
];

/** El apostrofo evita que la hoja de calculo ejecute como formula un texto que empiece con = + - o @. */
function celda(valor: string): string {
  const texto = /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
  return /[",\r\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}

function columnas({ paidAt, amountCents, currency, method, reference, charge, lease }: PagoAnual): string[] {
  const { unit, tenant } = lease;
  return [
    paidAt.toISOString().slice(0, 10),
    unit.property.name,
    unit.label,
    tenant.fullName,
    tenant.docNumber ? `${tenant.docType} ${tenant.docNumber}` : "",
    charge ? CHARGE_TYPE_LABEL[chargeTypeSchema.parse(charge.type)] : "",
    charge ? periodKey({ year: charge.periodYear, month: charge.periodMonth }) : "",
    (amountCents / 100).toFixed(2),
    currencySchema.parse(currency),
    PAYMENT_METHOD_LABEL[paymentMethodSchema.parse(method)],
    reference ?? "",
  ];
}

/** El BOM hace que Excel lea el archivo como UTF-8 y respete las tildes. */
export function csvDePagos(pagos: PagoAnual[]): string {
  const filas = [ENCABEZADO, ...pagos.map(columnas)];
  return "\uFEFF" + filas.map((fila) => fila.map(celda).join(",") + "\r\n").join("");
}

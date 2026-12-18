import { z } from "zod";
import { formatDate } from "./period";
import { cronogramaPublicado } from "./sunat-cronograma";

export const URL_CRONOGRAMA_SUNAT = "https://www.sunat.gob.pe/orientacion/cronogramas/index.html";

export const MESES_DEL_ANIO = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export const rucSchema = z
  .string()
  .trim()
  .regex(/^\d{11}$/, "El RUC debe tener 11 digitos");

export function ultimoDigitoRuc(ruc: string): string {
  return ruc.slice(-1);
}

export const anioSchema = z.coerce.number().int().min(2000).max(2100);

export const fechaOpcionalSchema = z
  .union([z.literal(""), z.iso.date("Fecha invalida")])
  .transform((value) => (value === "" ? null : new Date(value)));

export function textoVencimiento(
  fecha: Date | null,
  contexto?: { year: number; tieneRuc: boolean },
): string {
  if (fecha) return formatDate(fecha);
  if (contexto?.tieneRuc && !cronogramaPublicado(contexto.year)) {
    return "SUNAT aun no publica el cronograma de ese mes";
  }
  return "sin fecha";
}

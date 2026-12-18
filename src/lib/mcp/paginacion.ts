import { z } from "zod";
import { LIMITE_PAGINA_DEFECTO, LIMITE_PAGINA_MAX } from "./config";

export const paginacionEntrada = {
  limite: z
    .number()
    .int("El limite debe ser entero")
    .min(1, "El limite minimo es 1")
    .max(LIMITE_PAGINA_MAX, `El limite maximo es ${LIMITE_PAGINA_MAX}`)
    .default(LIMITE_PAGINA_DEFECTO)
    .describe(`Elementos por pagina (maximo ${LIMITE_PAGINA_MAX})`),
  desplazamiento: z
    .number()
    .int("El desplazamiento debe ser entero")
    .min(0, "El desplazamiento no puede ser negativo")
    .default(0)
    .describe("Cuantos elementos saltar; usa siguienteDesplazamiento de la pagina anterior"),
};

export type Pagina<T> = {
  elementos: T[];
  total: number;
  siguienteDesplazamiento: number | null;
};

export function armarPagina<T>(
  elementos: T[],
  total: number,
  desplazamiento: number,
): Pagina<T> {
  const siguiente = desplazamiento + elementos.length;
  return { elementos, total, siguienteDesplazamiento: siguiente < total ? siguiente : null };
}

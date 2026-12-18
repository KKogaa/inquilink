import type { Herramienta } from "../herramienta";
import { listarEdificios } from "./edificios";
import { listarContratosHerramienta, listarInquilinos, listarUnidades, verContrato, verInquilino } from "./padron";

export const HERRAMIENTAS: Herramienta[] = [
  listarEdificios,
  listarUnidades,
  listarInquilinos,
  verInquilino,
  listarContratosHerramienta,
  verContrato,
];

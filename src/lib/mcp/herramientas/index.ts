import type { Herramienta } from "../herramienta";
import { estadoCobranza, listarCargosHerramienta, listarGarantias, listarPagosHerramienta } from "./cobranza";
import { listarEdificios } from "./edificios";
import { estimadoSunatMes, resumenSunatAnual } from "./sunat";
import { listarContratosHerramienta, listarInquilinos, listarUnidades, verContrato, verInquilino } from "./padron";

export const HERRAMIENTAS: Herramienta[] = [
  listarEdificios,
  listarUnidades,
  listarInquilinos,
  verInquilino,
  listarContratosHerramienta,
  verContrato,
  estadoCobranza,
  listarCargosHerramienta,
  listarPagosHerramienta,
  listarGarantias,
  estimadoSunatMes,
  resumenSunatAnual,
];

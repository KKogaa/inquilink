import { db } from "./db";
import { whereContrato, type ContextoGrupo } from "./grupo";

export type EtapaArranque = "SIN_EDIFICIOS" | "SIN_CONTRATOS" | "COBRANDO";

export function etapaArranque(edificios: number, contratosActivos: number): EtapaArranque {
  if (edificios === 0) return "SIN_EDIFICIOS";
  if (contratosActivos === 0) return "SIN_CONTRATOS";
  return "COBRANDO";
}

export function mostrarSoloGuia(
  etapa: EtapaArranque,
  edificioElegido: boolean,
  pagos: number,
  garantias: number,
): boolean {
  if (etapa === "SIN_EDIFICIOS") return true;
  const hayHistorial = pagos > 0 || garantias > 0;
  return etapa === "SIN_CONTRATOS" && !edificioElegido && !hayHistorial;
}

export function contarContratosActivos(ctx: ContextoGrupo): Promise<number> {
  return db.lease.count({ where: { AND: [whereContrato(ctx), { status: "ACTIVE" }] } });
}

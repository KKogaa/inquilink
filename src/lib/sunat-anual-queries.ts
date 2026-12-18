import type { ContextoGrupo, PropertyScope } from "./grupo";
import { armarResumenSunat, type MesSunat, type ResumenMoneda } from "./sunat-anual";
import { estadoSinPago, getPagos1683 } from "./sunat-pago";
import { fechaVencimiento1683 } from "./sunat-vencimiento";
import { rentaRecibidaPorMes } from "./tax";

const MESES = Array.from({ length: 12 }, (_, index) => index + 1);

async function sunatDelMes(
  ctx: ContextoGrupo,
  year: number,
  month: number,
  ahora: Date,
): Promise<MesSunat["sunat"]> {
  const [dueDate, pagos] = await Promise.all([
    fechaVencimiento1683(ctx, year, month),
    getPagos1683(ctx, year, month),
  ]);
  return { sinPago: estadoSinPago(dueDate, ahora), pagos };
}

export async function getResumenSunatAnual(
  ctx: ContextoGrupo,
  year: number,
  scope: PropertyScope = {},
  ahora: Date = new Date(),
): Promise<ResumenMoneda[]> {
  const meses = await Promise.all(
    MESES.map(async (month): Promise<MesSunat> => {
      const [rentas, sunat] = await Promise.all([
        rentaRecibidaPorMes(ctx, year, month, scope),
        scope.propertyId ? null : sunatDelMes(ctx, year, month, ahora),
      ]);
      return { month, rentas, sunat };
    }),
  );
  return armarResumenSunat(meses);
}

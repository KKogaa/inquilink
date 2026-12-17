import type { PropertyScope } from "./queries";
import { armarResumenSunat, type MesSunat, type ResumenMoneda } from "./sunat-anual";
import { estadoMes1683, estadoSinPago, getPagos1683 } from "./sunat-pago";
import { fechaVencimiento1683 } from "./sunat-vencimiento";
import { rentaRecibidaPorMes } from "./tax";

const MESES = Array.from({ length: 12 }, (_, index) => index + 1);

async function sunatDelMes(year: number, month: number, ahora: Date): Promise<MesSunat["sunat"]> {
  const [estado, dueDate, pagos] = await Promise.all([
    estadoMes1683(year, month, ahora),
    fechaVencimiento1683(year, month),
    getPagos1683(year, month),
  ]);
  return { estado, sinPago: estadoSinPago(dueDate, ahora), pagos };
}

export async function getResumenSunatAnual(
  year: number,
  scope: PropertyScope = {},
  ahora: Date = new Date(),
): Promise<ResumenMoneda[]> {
  const meses = await Promise.all(
    MESES.map(async (month): Promise<MesSunat> => {
      const [rentas, sunat] = await Promise.all([
        rentaRecibidaPorMes(year, month, scope),
        scope.propertyId ? null : sunatDelMes(year, month, ahora),
      ]);
      return { month, rentas, sunat };
    }),
  );
  return armarResumenSunat(meses);
}

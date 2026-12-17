import { db } from "./db";
import { CURRENCIES, type Currency } from "./domain";
import { addMonths, type Period } from "./period";
import type { PropertyScope } from "./queries";

/**
 * Pago mensual del arrendamiento (renta de primera categoria, Formulario 1683): 6.25% sobre la
 * renta neta, que equivale al 5% de la renta bruta cobrada. Fuente: cartilla de instrucciones de
 * SUNAT para renta de primera categoria (arrendamiento). Es un estimado: confirmar con el contador.
 */
export const TASA_RENTA_1683_PORCENTAJE = 5;

export type RentaUnidad = {
  unitId: string;
  unitLabel: string;
  baseCents: number;
  estimadoCents: number;
  otrosCobrosCents: number;
};

export type RentaEdificio = {
  propertyId: string;
  propertyName: string;
  baseCents: number;
  estimadoCents: number;
  otrosCobrosCents: number;
  porUnidad: RentaUnidad[];
};

export type RentaMoneda = {
  currency: Currency;
  baseCents: number;
  estimadoCents: number;
  otrosCobrosCents: number;
  porEdificio: RentaEdificio[];
};

type Cobro = {
  currency: Currency;
  propertyId: string;
  propertyName: string;
  unitId: string;
  unitLabel: string;
  baseCents: number;
  otrosCobrosCents: number;
};

/** 5% exacto, al centimo. Se usa en el desglose por edificio y unidad. */
function estimadoExactoCents(baseCents: number): number {
  return Math.round((baseCents * TASA_RENTA_1683_PORCENTAJE) / 100);
}

/**
 * Regla de redondeo: el estimado total en soles se redondea al sol entero (0.50 hacia arriba),
 * calculado sobre la base total y no sumando partes. En USD queda al centimo: la conversion a
 * soles, y con ella el redondeo, esta pendiente de confirmar con el contador.
 */
function estimadoTotalCents(baseCents: number, currency: Currency): number {
  if (currency !== "PEN") return estimadoExactoCents(baseCents);
  return Math.round((baseCents * TASA_RENTA_1683_PORCENTAJE) / 10_000) * 100;
}

function sumar(cobros: Cobro[]) {
  const baseCents = cobros.reduce((sum, cobro) => sum + cobro.baseCents, 0);
  const otrosCobrosCents = cobros.reduce((sum, cobro) => sum + cobro.otrosCobrosCents, 0);
  return { baseCents, otrosCobrosCents };
}

function porUnidad(cobros: Cobro[]): RentaUnidad[] {
  return [...Map.groupBy(cobros, (cobro) => cobro.unitId).values()]
    .map((grupo) => {
      const totales = sumar(grupo);
      const { unitId, unitLabel } = grupo[0];
      return { unitId, unitLabel, ...totales, estimadoCents: estimadoExactoCents(totales.baseCents) };
    })
    .sort((a, b) => a.unitLabel.localeCompare(b.unitLabel, "es"));
}

function porEdificio(cobros: Cobro[]): RentaEdificio[] {
  return [...Map.groupBy(cobros, (cobro) => cobro.propertyId).values()]
    .map((grupo) => {
      const totales = sumar(grupo);
      const { propertyId, propertyName } = grupo[0];
      return {
        propertyId,
        propertyName,
        ...totales,
        estimadoCents: estimadoExactoCents(totales.baseCents),
        porUnidad: porUnidad(grupo),
      };
    })
    .sort((a, b) => a.propertyName.localeCompare(b.propertyName, "es"));
}

/**
 * Renta cobrada en el mes (base caja, por `paidAt`), separada por moneda. PEN siempre viene,
 * aunque sea en cero; USD solo si hubo cobros. La garantia no aparece porque no es un Payment.
 * Un pago sin cargo asociado cuenta como alquiler: asi queda cuando se registra antes de
 * generar el cargo del mes. Los pagos contra otros cargos van en `otrosCobrosCents`.
 */
export async function rentaRecibidaPorMes(
  year: number,
  month: number,
  scope: PropertyScope = {},
): Promise<RentaMoneda[]> {
  const period: Period = { year, month };
  const next = addMonths(period, 1);
  const pagos = await db.payment.findMany({
    where: {
      // Las fechas de pago se guardan a medianoche UTC.
      paidAt: {
        gte: new Date(Date.UTC(period.year, period.month - 1, 1)),
        lt: new Date(Date.UTC(next.year, next.month - 1, 1)),
      },
      ...(scope.propertyId ? { lease: { unit: { propertyId: scope.propertyId } } } : {}),
    },
    include: { charge: true, lease: { include: { unit: { include: { property: true } } } } },
  });

  const cobros = pagos.map((pago): Cobro => {
    const esAlquiler = pago.charge === null || pago.charge.type === "RENT";
    const { unit } = pago.lease;
    return {
      currency: pago.currency as Currency,
      propertyId: unit.propertyId,
      propertyName: unit.property.name,
      unitId: unit.id,
      unitLabel: unit.label,
      baseCents: esAlquiler ? pago.amountCents : 0,
      otrosCobrosCents: esAlquiler ? 0 : pago.amountCents,
    };
  });

  const porMoneda = Map.groupBy(cobros, (cobro) => cobro.currency);
  return CURRENCIES.filter((currency) => currency === "PEN" || porMoneda.has(currency)).map(
    (currency) => {
      const grupo = porMoneda.get(currency) ?? [];
      const totales = sumar(grupo);
      return {
        currency,
        ...totales,
        estimadoCents: estimadoTotalCents(totales.baseCents, currency),
        porEdificio: porEdificio(grupo),
      };
    },
  );
}

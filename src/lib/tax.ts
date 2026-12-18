import { db } from "./db";
import { CURRENCIES, type Currency } from "./domain";
import { addMonths, type Period } from "./period";
import { wherePago, type ContextoGrupo, type PropertyScope } from "./grupo";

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

async function pagosDelMes(ctx: ContextoGrupo, year: number, month: number, scope: PropertyScope) {
  const period: Period = { year, month };
  const next = addMonths(period, 1);
  return db.payment.findMany({
    where: {
      // Las fechas de pago se guardan a medianoche UTC.
      paidAt: {
        gte: new Date(Date.UTC(period.year, period.month - 1, 1)),
        lt: new Date(Date.UTC(next.year, next.month - 1, 1)),
      },
      ...wherePago(ctx, scope),
    },
    include: {
      charge: true,
      lease: { include: { tenant: true, unit: { include: { property: true } } } },
    },
  });
}

type PagoDelMes = Awaited<ReturnType<typeof pagosDelMes>>[number];

function esAlquiler(pago: PagoDelMes): boolean {
  return pago.charge === null || pago.charge.type === "RENT";
}

/**
 * Renta cobrada en el mes (base caja, por `paidAt`), separada por moneda. PEN siempre viene,
 * aunque sea en cero; USD solo si hubo cobros. La garantia no aparece porque no es un Payment.
 * Un pago sin cargo asociado cuenta como alquiler: asi queda cuando se registra antes de
 * generar el cargo del mes. Los pagos contra otros cargos van en `otrosCobrosCents`.
 */
export async function rentaRecibidaPorMes(
  ctx: ContextoGrupo,
  year: number,
  month: number,
  scope: PropertyScope = {},
): Promise<RentaMoneda[]> {
  const pagos = await pagosDelMes(ctx, year, month, scope);

  const cobros = pagos.map((pago): Cobro => {
    const alquiler = esAlquiler(pago);
    const { unit } = pago.lease;
    return {
      currency: pago.currency as Currency,
      propertyId: unit.propertyId,
      propertyName: unit.property.name,
      unitId: unit.id,
      unitLabel: unit.label,
      baseCents: alquiler ? pago.amountCents : 0,
      otrosCobrosCents: alquiler ? 0 : pago.amountCents,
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

export type RentaContrato = {
  leaseId: string;
  tenantName: string;
  docType: string;
  docNumber: string | null;
  propertyName: string;
  unitLabel: string;
  baseCents: number;
  estimadoCents: number;
};

export type RentaContratosMoneda = { currency: Currency; contratos: RentaContrato[] };

function filaContrato(grupo: PagoDelMes[], currency: Currency): RentaContrato {
  const { tenant, unit } = grupo[0].lease;
  const baseCents = grupo.reduce((sum, pago) => sum + pago.amountCents, 0);
  return {
    leaseId: grupo[0].leaseId,
    tenantName: tenant.fullName,
    docType: tenant.docType,
    docNumber: tenant.docNumber,
    propertyName: unit.property.name,
    unitLabel: unit.label,
    baseCents,
    estimadoCents: estimadoTotalCents(baseCents, currency),
  };
}

function contratosDeMoneda(pagos: PagoDelMes[], currency: Currency): RentaContrato[] {
  return [...Map.groupBy(pagos, (pago) => pago.leaseId).values()]
    .map((grupo) => filaContrato(grupo, currency))
    .filter((contrato) => contrato.baseCents > 0)
    .sort(
      (a, b) =>
        a.propertyName.localeCompare(b.propertyName, "es") ||
        a.unitLabel.localeCompare(b.unitLabel, "es", { numeric: true }),
    );
}

/**
 * Datos para llenar cada 1683: una fila por contrato que cobro alquiler en el mes, separadas por
 * moneda (nunca se suman entre monedas). El estimado de cada fila sigue la regla del total:
 * al sol entero en PEN, al centimo en USD. Un contrato sin alquiler cobrado no aparece.
 */
export async function rentaPorContratoMes(
  ctx: ContextoGrupo,
  year: number,
  month: number,
  scope: PropertyScope = {},
): Promise<RentaContratosMoneda[]> {
  const pagos = (await pagosDelMes(ctx, year, month, scope)).filter(esAlquiler);
  const porMoneda = Map.groupBy(pagos, (pago) => pago.currency as Currency);

  return CURRENCIES.filter((currency) => porMoneda.has(currency))
    .map((currency) => ({ currency, contratos: contratosDeMoneda(porMoneda.get(currency) ?? [], currency) }))
    .filter(({ contratos }) => contratos.length > 0);
}

import type { Caso } from "./casos";

const comoJson = (valor: unknown) => JSON.stringify(valor);
const AHORA = new Date("2026-06-01T17:00:00Z");
const NUEVO_RUC = "20100000009";

const pagoDe = (marca: string, extra: Record<string, unknown> = {}) => ({
  periodo: { year: 2026, month: 1 },
  currency: "PEN" as const,
  amountCents: 7500,
  paidAt: new Date("2026-03-10"),
  numeroOrden: `ORDEN-${marca}`,
  ...extra,
});

const fechas = (r: unknown) => [...(r as Map<number, Date>)].map(([mes, fecha]) => [mes, fecha.toISOString().slice(0, 10)]);

/** Casos de SUNAT; casos.ts los suma a CASOS_AISLAMIENTO. */
export const CASOS_SUNAT: Record<string, Caso> = {
  "sunat-vencimiento.ts#getRuc": {
    async ejecutar(ctx) {
      return (await import("@/lib/sunat-vencimiento")).getRuc(ctx);
    },
    rechazo: (r, { b }) => r === b.ruc,
    exito: (r, { a }) => r === a.ruc,
  },
  "sunat-vencimiento.ts#guardarRuc": {
    async ejecutar(ctx) {
      const { getRuc, guardarRuc } = await import("@/lib/sunat-vencimiento");
      const original = await getRuc(ctx);
      await guardarRuc(ctx, NUEVO_RUC);
      const despues = await getRuc(ctx);
      await guardarRuc(ctx, original!);
      return { original, despues };
    },
    rechazo: (r, { b }) => comoJson(r) === comoJson({ original: b.ruc, despues: NUEVO_RUC }),
    exito: (r, { a }) => comoJson(r) === comoJson({ original: a.ruc, despues: NUEVO_RUC }),
  },
  "sunat-vencimiento.ts#fechaVencimiento1683": {
    async ejecutar(ctx) {
      return (await import("@/lib/sunat-vencimiento")).fechaVencimiento1683(ctx, 2026, 1);
    },
    rechazo: (r) => comoJson(r) === comoJson(new Date("2026-02-25")),
    exito: (r) => comoJson(r) === comoJson(new Date("2026-02-24")),
  },
  "sunat-vencimiento.ts#getVencimientosDelAnio": {
    async ejecutar(ctx) {
      return fechas(await (await import("@/lib/sunat-vencimiento")).getVencimientosDelAnio(ctx, 2026));
    },
    rechazo: (r) => comoJson(r) === comoJson([[1, "2026-02-25"]]),
    exito: (r) => comoJson(r) === comoJson([[1, "2026-02-24"]]),
  },
  "sunat-vencimiento.ts#reemplazarVencimientos": {
    async ejecutar(ctx) {
      const { getVencimientosDelAnio, reemplazarVencimientos } = await import("@/lib/sunat-vencimiento");
      const original = await getVencimientosDelAnio(ctx, 2026);
      await reemplazarVencimientos(ctx, 2026, [
        { month: 1, dueDate: new Date("2026-02-27") },
        { month: 2, dueDate: new Date("2026-03-27") },
      ]);
      const despues = fechas(await getVencimientosDelAnio(ctx, 2026));
      await reemplazarVencimientos(ctx, 2026, [
        { month: 1, dueDate: original.get(1)! },
        { month: 2, dueDate: null },
      ]);
      return despues;
    },
    rechazo: (r) => comoJson(r) === comoJson([[1, "2026-02-27"], [2, "2026-03-27"]]),
    exito: (r) => comoJson(r) === comoJson([[1, "2026-02-27"], [2, "2026-03-27"]]),
  },
  "sunat-pago.ts#registrarPago1683": {
    async ejecutar(ctx, ids, { a }) {
      const { registrarPago1683 } = await import("@/lib/sunat-pago");
      const resultado = await registrarPago1683(ctx, pagoDe(a.marca, { numeroOrden: "CASO-REGISTRO", propertyId: ids.edificio }));
      const { db } = await import("@/lib/db");
      await db.sunatPago.deleteMany({ where: { numeroOrden: "CASO-REGISTRO" } });
      return resultado;
    },
    rechazo: (r) => r === false,
    exito: (r) => r === true,
    igualAlDesconocido: true,
  },
  "sunat-pago.ts#actualizarPago1683": {
    async ejecutar(ctx, _ids, { a }) {
      const { actualizarPago1683 } = await import("@/lib/sunat-pago");
      return actualizarPago1683(ctx, a.ids.sunatPago, pagoDe(a.marca));
    },
    rechazo: (r) => r === false,
    exito: (r) => r === true,
  },
  "sunat-pago.ts#eliminarPago1683": {
    async ejecutar(ctx, _ids, { a }) {
      const { eliminarPago1683 } = await import("@/lib/sunat-pago");
      if (ctx.grupoId !== a.ctx.grupoId) return eliminarPago1683(ctx, a.ids.sunatPago);
      const { db } = await import("@/lib/db");
      const temporal = await db.sunatPago.create({
        data: {
          grupoId: ctx.grupoId,
          periodYear: 2026,
          periodMonth: 5,
          amountCents: 100,
          paidAt: new Date("2026-06-10"),
          numeroOrden: "CASO-ELIMINAR",
        },
      });
      return eliminarPago1683(ctx, temporal.id);
    },
    rechazo: (r) => r === false,
    exito: (r) => r === true,
  },
  "sunat-pago.ts#getPagos1683": {
    async ejecutar(ctx) {
      return (await import("@/lib/sunat-pago")).getPagos1683(ctx, 2026, 1);
    },
    // B cobro en febrero: en enero no tiene pagos, y los de A no se le cuelan.
    rechazo: (r) => (r as unknown[]).length === 0,
    exito: (r, { a }) => (r as { id: string }[]).map((p) => p.id).join() === a.ids.sunatPago,
  },
  "sunat-pago.ts#estadoMes1683": {
    async ejecutar(ctx) {
      return (await import("@/lib/sunat-pago")).estadoMes1683(ctx, 2026, 1, AHORA);
    },
    rechazo: (r) => r === "vencido",
    exito: (r) => r === "pagado",
  },
  "sunat-aviso.ts#getAvisos1683": {
    async ejecutar(ctx) {
      return (await import("@/lib/sunat-aviso")).getAvisos1683(ctx, AHORA);
    },
    rechazo: (r) => (r as { avisos: { tipo: string; montos: unknown[] }[] }).avisos.every(({ montos }) => montos.length === 1),
    exito: (r) => (r as { avisos: unknown[] }).avisos.length === 0,
  },
  "sunat-aviso.ts#primerPeriodoConCobros": {
    async ejecutar(ctx) {
      return (await import("@/lib/sunat-aviso")).primerPeriodoConCobros(ctx);
    },
    rechazo: (r) => comoJson(r) === comoJson({ year: 2026, month: 1 }),
    // Otros casos (pagos.ts#guardarPago) agregan pagos anteriores al sembrado a A: basta con no ser posterior.
    exito: (r) => {
      const periodo = r as { year: number; month: number } | null;
      return periodo !== null && periodo.year * 12 + periodo.month <= 2026 * 12 + 1;
    },
  },
  "tax.ts#rentaRecibidaPorMes": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/tax")).rentaRecibidaPorMes(ctx, 2026, 1, { propertyId: ids.edificio });
    },
    rechazo: (r) => (r as { baseCents: number }[]).every((moneda) => moneda.baseCents === 0),
    exito: (r) => (r as { currency: string; baseCents: number }[]).find((moneda) => moneda.currency === "PEN")?.baseCents === 150000,
    igualAlDesconocido: true,
  },
  "tax.ts#rentaPorContratoMes": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/tax")).rentaPorContratoMes(ctx, 2026, 1, { propertyId: ids.edificio });
    },
    rechazo: (r) => (r as unknown[]).length === 0,
    exito: (r) => (r as { currency: string; contratos: { baseCents: number }[] }[]).find((m) => m.currency === "PEN")?.contratos[0]?.baseCents === 150000,
    igualAlDesconocido: true,
  },
  "resumen-anual-queries.ts#getPagosDelAnio": {
    async ejecutar(ctx) {
      return (await import("@/lib/resumen-anual-queries")).getPagosDelAnio(ctx, 2026);
    },
    rechazo: (r, { b }) => (r as { id: string }[]).map((p) => p.id).join() === b.ids.pago,
    exito: (r, { a }) => (r as { id: string }[]).map((p) => p.id).join() === a.ids.pago,
  },
};

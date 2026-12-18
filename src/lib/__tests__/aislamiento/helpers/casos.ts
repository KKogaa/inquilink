import type { ContextoGrupo } from "@/lib/grupo";
import { CASOS_SUNAT } from "./casos-sunat";
import type { Mundo } from "./dos-grupos";

/** Ids que se le pasan a la funcion: los del otro grupo, o inventados para comparar la respuesta. */
export type IdsCaso = Mundo["ids"];

export type Caso = {
  /** Llama a la funcion como `ctx` sobre `ids`; las listas ignoran los ids. */
  ejecutar(ctx: ContextoGrupo, ids: IdsCaso, m: { a: Mundo; b: Mundo }): Promise<unknown>;
  /** La respuesta cuando B apunta a ids de A: nula, vacia o un rechazo. */
  rechazo(resultado: unknown, m: { a: Mundo; b: Mundo }): boolean;
  /** La misma funcion como A sobre sus propios ids: prueba que la funcion no devuelve siempre vacio. */
  exito(resultado: unknown, m: { a: Mundo; b: Mundo }): boolean;
  /** Un id ajeno debe dar exactamente la misma respuesta que uno inexistente. */
  igualAlDesconocido?: boolean;
};

const datosEdificio = { name: "Edificio de prueba", address: "Calle 1", district: null, notes: null };
const datosInquilino = (fullName: string, docNumber: string) => ({
  fullName,
  docType: "DNI" as const,
  docNumber,
  phone: "",
  email: "",
  notes: "",
});

const terminosContrato = (ids: IdsCaso) => ({
  unitId: ids.unidad,
  tenantId: ids.inquilino,
  startDate: new Date("2026-03-01"),
  rentCents: 100000,
  currency: "PEN" as const,
  dueDay: 5,
});

async function resultadoDeAlta(alta: () => Promise<unknown>): Promise<string> {
  try {
    await alta();
    return "ok";
  } catch (error) {
    const { name, constructor } = error as Error;
    const clase = constructor.name === "Error" ? name : constructor.name;
    return clase === "LeaseOverlapError" ? clase : `${clase}: ${(error as Error).message}`;
  }
}

const datosUnidad = { label: "CASO-1", floor: null, bedrooms: null, area: null, notes: null };

const datosOrden = () => ({
  title: "Fuga en el bano",
  description: null,
  category: "PLUMBING" as const,
  priority: "NORMAL" as const,
  status: "REPORTED" as const,
  reportedAt: new Date("2026-03-01"),
  resolvedAt: null,
  costCents: null,
  currency: "PEN" as const,
  vendor: null,
  paidBy: "OWNER" as const,
  leaseId: null,
});
const datosFoto = { pathname: "unidades/caso.jpg", contentType: "image/jpeg", sizeBytes: 1234, caption: null };

const datosMasivo = { desde: 9, hasta: 9, porPiso: 1 };

const comoJson = (valor: unknown) => JSON.stringify(valor);
const contiene = (valor: unknown, id: string) => (JSON.stringify(valor) ?? "").includes(id);

/** Clave: "archivo#funcion", igual que las que detecta estatico.test.ts. */
export const CASOS_AISLAMIENTO: Record<string, Caso> = {
  "edificios.ts#listBuildings": {
    async ejecutar(ctx) {
      return (await import("@/lib/edificios")).listBuildings(ctx);
    },
    rechazo: (r, { b }) => (r as { id: string }[]).map((e) => e.id).join() === b.ids.edificio,
    exito: (r, { a }) => (r as { id: string }[]).map((e) => e.id).join() === a.ids.edificio,
  },
  "edificios.ts#listarEdificiosPagina": {
    async ejecutar(ctx) {
      return (await import("@/lib/edificios")).listarEdificiosPagina(ctx, { limite: 10, desplazamiento: 0 });
    },
    rechazo: (r, { b }) => {
      const { filas, total } = r as { filas: { id: string }[]; total: number };
      return total === 1 && filas[0].id === b.ids.edificio;
    },
    exito: (r, { a }) => (r as { filas: { id: string }[] }).filas[0]?.id === a.ids.edificio,
  },
  "edificios.ts#getBuilding": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/edificios")).getBuilding(ctx, ids.edificio);
    },
    rechazo: (r) => r === null,
    exito: (r, { a }) => (r as { id: string } | null)?.id === a.ids.edificio,
    igualAlDesconocido: true,
  },
  "edificios.ts#createBuilding": {
    async ejecutar(ctx) {
      const { createBuilding } = await import("@/lib/edificios");
      await createBuilding(ctx, { ...datosEdificio, name: `Nuevo de ${ctx.userId}` });
      const { db } = await import("@/lib/db");
      return db.property.findMany({ where: { name: `Nuevo de ${ctx.userId}` } });
    },
    // Lo que B crea queda en el grupo de B, nunca en el de A.
    rechazo: (r, { b }) => (r as { grupoId: string }[]).every((e) => e.grupoId === b.ctx.grupoId),
    exito: (r, { a }) => (r as { grupoId: string }[]).every((e) => e.grupoId === a.ctx.grupoId),
  },
  "edificios.ts#updateBuilding": {
    async ejecutar(ctx, ids, { a }) {
      const { updateBuilding } = await import("@/lib/edificios");
      return updateBuilding(ctx, ids.edificio, { ...datosEdificio, name: `Edificio ${a.marca}`, address: `Calle ${a.marca} 1` });
    },
    rechazo: (r) => r === false,
    exito: (r) => r === true,
    igualAlDesconocido: true,
  },
  "edificios.ts#deleteBuilding": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/edificios")).deleteBuilding(ctx, ids.edificio);
    },
    rechazo: (r) => comoJson(r) === comoJson({ deleted: false, reason: "El edificio no existe" }),
    // A tiene unidades: no se borra, pero la respuesta prueba que lo encontro.
    exito: (r) => (r as { reason?: string }).reason?.includes("1 unidad(es)") === true,
    igualAlDesconocido: true,
  },
  "unidades.ts#listUnits": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/unidades")).listUnits(ctx, ids.edificio);
    },
    rechazo: (r) => (r as unknown[]).length === 0,
    exito: (r, { a }) => (r as { id: string }[]).map((u) => u.id).join() === a.ids.unidad,
    igualAlDesconocido: true,
  },
  "unidades.ts#listUnitsWithOccupancy": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/unidades")).listUnitsWithOccupancy(ctx, { propertyId: ids.edificio });
    },
    rechazo: (r) => (r as unknown[]).length === 0,
    exito: (r, { a }) => (r as { id: string }[]).map((u) => u.id).join() === a.ids.unidad,
    igualAlDesconocido: true,
  },
  "unidades.ts#getUnitDetail": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/unidades")).getUnitDetail(ctx, ids.edificio, ids.unidad);
    },
    rechazo: (r) => r === null,
    exito: (r, { a }) => (r as { unit: { id: string } } | null)?.unit.id === a.ids.unidad,
    igualAlDesconocido: true,
  },
  "unidades.ts#createUnit": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/unidades")).createUnit(ctx, ids.edificio, datosUnidad);
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "El edificio no existe" }),
    exito: (r) => comoJson(r) === comoJson({ ok: true }),
    igualAlDesconocido: true,
  },
  "unidades.ts#updateUnit": {
    async ejecutar(ctx, ids, { a }) {
      return (await import("@/lib/unidades")).updateUnit(ctx, ids.unidad, { ...datosUnidad, label: `U-${a.marca}` });
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "La unidad no existe" }),
    exito: (r) => comoJson(r) === comoJson({ ok: true }),
    igualAlDesconocido: true,
  },
  "unidades.ts#deleteUnit": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/unidades")).deleteUnit(ctx, ids.unidad);
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "La unidad no existe" }),
    // A tiene un contrato: no se borra, pero la respuesta prueba que la encontro.
    exito: (r) => (r as { error?: string }).error === "No se puede eliminar: la unidad tiene contratos",
    igualAlDesconocido: true,
  },
  "unidades.ts#previewUnitsBulk": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/unidades")).previewUnitsBulk(ctx, ids.edificio, datosMasivo);
    },
    rechazo: (r) => r === null,
    exito: (r) => Array.isArray(r),
    igualAlDesconocido: true,
  },
  "unidades.ts#createUnitsBulk": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/unidades")).createUnitsBulk(ctx, ids.edificio, datosMasivo);
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "El edificio no existe" }),
    exito: (r) => (r as { ok: boolean }).ok === true,
    igualAlDesconocido: true,
  },
  "mantenimiento.ts#createOrder": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/mantenimiento")).createOrder(ctx, ids.unidad, datosOrden());
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "La unidad no existe" }),
    exito: (r) => (r as { ok: boolean }).ok === true,
    igualAlDesconocido: true,
  },
  "mantenimiento.ts#updateOrder": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/mantenimiento")).updateOrder(ctx, ids.orden, datosOrden());
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "La reparacion no existe" }),
    exito: (r) => (r as { ok: boolean }).ok === true,
    igualAlDesconocido: true,
  },
  "mantenimiento.ts#listOrders": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/mantenimiento")).listOrders(ctx, ids.unidad);
    },
    rechazo: (r) => (r as unknown[]).length === 0,
    exito: (r, { a }) => (r as { id: string }[]).some((o) => o.id === a.ids.orden),
    igualAlDesconocido: true,
  },
  "fotos.ts#createPhoto": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/fotos")).createPhoto(ctx, ids.unidad, datosFoto);
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "La unidad no existe" }),
    exito: (r) => (r as { ok: boolean }).ok === true,
    igualAlDesconocido: true,
  },
  "fotos.ts#updatePhoto": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/fotos")).updatePhoto(ctx, ids.foto, { caption: null, sortOrder: 0 });
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "La foto no existe" }),
    exito: (r) => (r as { ok: boolean }).ok === true,
    igualAlDesconocido: true,
  },
  "fotos.ts#listPhotos": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/fotos")).listPhotos(ctx, ids.unidad);
    },
    rechazo: (r) => (r as unknown[]).length === 0,
    exito: (r, { a }) => (r as { id: string }[]).some((f) => f.id === a.ids.foto),
    igualAlDesconocido: true,
  },
  "queries.ts#getProperties": {
    async ejecutar(ctx) {
      return (await import("@/lib/queries")).getProperties(ctx);
    },
    rechazo: (r, { a, b }) => {
      const ids = (r as { id: string }[]).map((e) => e.id);
      return ids.includes(b.ids.edificio) && !ids.includes(a.ids.edificio);
    },
    exito: (r, { a, b }) => {
      const ids = (r as { id: string }[]).map((e) => e.id);
      return ids.includes(a.ids.edificio) && !ids.includes(b.ids.edificio);
    },
  },
  "tenants.ts#getTenantRosters": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/tenants")).getTenantRosters(ctx, { propertyId: ids.edificio });
    },
    rechazo: (r) => (r as unknown[]).length === 0,
    exito: (r, { a }) => contiene(r, a.ids.inquilino),
    igualAlDesconocido: true,
  },
  "tenants.ts#getTenant": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/tenants")).getTenant(ctx, ids.inquilino);
    },
    rechazo: (r) => r === null,
    exito: (r, { a }) => (r as { id: string } | null)?.id === a.ids.inquilino,
    igualAlDesconocido: true,
  },
  "tenants.ts#createTenant": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/tenants")).createTenant(ctx, ids.edificio, datosInquilino("Nuevo", "87654321"));
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "El edificio no existe" }),
    exito: (r) => comoJson(r) === comoJson({ ok: true }),
    igualAlDesconocido: true,
  },
  "tenants.ts#updateTenant": {
    async ejecutar(ctx, ids, { a }) {
      return (await import("@/lib/tenants")).updateTenant(ctx, ids.inquilino, datosInquilino(`Inquilino ${a.marca}`, "11112222"));
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "El inquilino no existe" }),
    exito: (r) => comoJson(r) === comoJson({ ok: true }),
    igualAlDesconocido: true,
  },
  "tenants.ts#deleteTenant": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/tenants")).deleteTenant(ctx, ids.inquilino);
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "El inquilino no existe" }),
    exito: (r) => (r as { error?: string }).error === "No se puede eliminar: el inquilino tiene contratos",
    igualAlDesconocido: true,
  },
  "inquilino-historial.ts#getTenantHistory": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/inquilino-historial")).getTenantHistory(ctx, ids.inquilino);
    },
    rechazo: (r) => r === null,
    exito: (r, { a }) => contiene(r, a.ids.contrato),
    igualAlDesconocido: true,
  },
  "contratos.ts#getLeaseFormOptions": {
    async ejecutar(ctx) {
      return (await import("@/lib/contratos")).getLeaseFormOptions(ctx);
    },
    rechazo: (r, { b }) => contiene(r, b.ids.unidad) && contiene(r, b.ids.inquilino),
    exito: (r, { a }) => contiene(r, a.ids.unidad) && contiene(r, a.ids.inquilino),
  },
  "contratos.ts#listarContratos": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/contratos")).listarContratos(ctx, {
        scope: { propertyId: ids.edificio },
        limite: 10,
        desplazamiento: 0,
      });
    },
    rechazo: (r) => (r as { total: number; filas: unknown[] }).total === 0 && (r as { filas: unknown[] }).filas.length === 0,
    exito: (r, { a }) => (r as { filas: { id: string }[] }).filas.map((c) => c.id).join() === a.ids.contrato,
    igualAlDesconocido: true,
  },
  "contratos.ts#getLeaseDetail": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/contratos")).getLeaseDetail(ctx, ids.contrato);
    },
    rechazo: (r) => r === null,
    exito: (r, { a }) => (r as { id: string } | null)?.id === a.ids.contrato,
    igualAlDesconocido: true,
  },
  "contrato-editar.ts#updateLeaseTerms": {
    async ejecutar(ctx, ids, { a }) {
      return (await import("@/lib/contrato-editar")).updateLeaseTerms(ctx, ids.contrato, {
        endDate: null,
        signedAt: null,
        dueDay: 5,
        noticeDays: 30,
        notes: a.marca,
      });
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "El contrato no existe" }),
    exito: (r) => comoJson(r) === comoJson({ ok: true }),
    igualAlDesconocido: true,
  },
  "renta-cambio.ts#recordRentChange": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/renta-cambio")).recordRentChange(ctx, {
        leaseId: ids.contrato,
        period: { year: 2030, month: 1 },
        rent: 170000,
      });
    },
    rechazo: (r) => comoJson(r) === comoJson({ status: "error", error: "El contrato no existe" }),
    exito: (r) => comoJson(r) === comoJson({ status: "saved" }),
    igualAlDesconocido: true,
  },
  "renta-cambio.ts#getRentHistory": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/renta-cambio")).getRentHistory(ctx, ids.contrato);
    },
    rechazo: (r) => r === null,
    exito: (r, { a }) => (r as { id: string } | null)?.id === a.ids.contrato,
    igualAlDesconocido: true,
  },
  "queries.ts#listarCargos": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/queries")).listarCargos(ctx, {
        scope: { propertyId: ids.edificio },
        contratoId: ids.contrato,
        limite: 10,
        desplazamiento: 0,
      });
    },
    rechazo: (r) => (r as { total: number; filas: unknown[] }).total === 0 && (r as { totales: unknown[] }).totales.length === 0,
    exito: (r, { a }) => (r as { filas: { id: string }[] }).filas.map((f) => f.id).join() === a.ids.cargo,
    igualAlDesconocido: true,
  },
  "pagos.ts#listarPagos": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/pagos")).listarPagos(ctx, {
        scope: { propertyId: ids.edificio },
        contratoId: ids.contrato,
        limite: 10,
        desplazamiento: 0,
      });
    },
    rechazo: (r) => (r as { total: number; filas: unknown[] }).total === 0 && (r as { totales: unknown[] }).totales.length === 0,
    exito: (r, { a }) => (r as { filas: { id: string }[] }).filas.map((f) => f.id).join() === a.ids.pago,
    igualAlDesconocido: true,
  },
  "pagos.ts#prepararPago": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/pagos")).prepararPago(ctx, {
        leaseId: ids.contrato,
        paidAt: "2026-01-03",
        amount: "100",
        currency: "PEN",
        method: "CASH",
        period: { year: 2026, month: 1 },
      });
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "El contrato no existe" }),
    exito: (r) => (r as { ok: boolean }).ok === true,
    igualAlDesconocido: true,
  },
  "pagos.ts#guardarPago": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/pagos")).guardarPago(ctx, {
        leaseId: ids.contrato,
        chargeId: ids.cargo,
        periodYear: 2025,
        periodMonth: 12,
        paidAt: "2025-12-03",
        amountCents: 100,
        currency: "PEN",
        method: "CASH",
        reference: null,
      });
    },
    rechazo: (r) => r === false,
    exito: (r) => r === true,
    igualAlDesconocido: true,
  },
  "garantia.ts#prepararMovimientoGarantia": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/garantia")).prepararMovimientoGarantia(ctx, {
        leaseId: ids.contrato,
        type: "RECEIVED",
        occurredAt: "2026-01-02",
        amount: "100",
        method: "CASH",
      });
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "El contrato no existe" }),
    exito: (r) => (r as { ok: boolean }).ok === true,
    igualAlDesconocido: true,
  },
  "garantia.ts#guardarMovimientoGarantia": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/garantia")).guardarMovimientoGarantia(ctx, {
        leaseId: ids.contrato,
        type: "RECEIVED",
        occurredAt: "2026-01-02",
        amountCents: 100,
        currency: "PEN",
        method: "CASH",
        reference: null,
        reason: null,
      });
    },
    rechazo: (r) => r === false,
    exito: (r) => r === true,
    igualAlDesconocido: true,
  },
  "salida.ts#prepararSalida": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/salida")).prepararSalida(ctx, { leaseId: ids.contrato, movedOutAt: "2026-12-01" });
    },
    rechazo: (r) => comoJson(r) === comoJson({ ok: false, error: "El contrato no existe" }),
    exito: (r) => (r as { ok: boolean }).ok === true,
    igualAlDesconocido: true,
  },
  "salida.ts#guardarSalida": {
    async ejecutar(ctx, ids) {
      const { guardarSalida } = await import("@/lib/salida");
      const guardado = await guardarSalida(ctx, {
        leaseId: ids.contrato,
        movedOutAt: "2026-12-01",
        noticeGivenAt: null,
        endDate: new Date("2026-12-01"),
      });
      if (guardado) {
        const { db } = await import("@/lib/db");
        await db.lease.update({
          where: { id: ids.contrato },
          data: { status: "ACTIVE", movedOutAt: null, endDate: null },
        });
      }
      return guardado;
    },
    rechazo: (r) => r === false,
    exito: (r) => r === true,
    igualAlDesconocido: true,
  },
  "queries.ts#getLeaseRowsForPeriod": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/queries")).getLeaseRowsForPeriod(ctx, { year: 2026, month: 1 }, { propertyId: ids.edificio });
    },
    rechazo: (r) => (r as unknown[]).length === 0,
    exito: (r, { a }) => contiene(r, a.ids.contrato),
    igualAlDesconocido: true,
  },
  "queries.ts#getRecentPayments": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/queries")).getRecentPayments(ctx, 10, { propertyId: ids.edificio });
    },
    rechazo: (r) => (r as unknown[]).length === 0,
    exito: (r, { a }) => contiene(r, a.ids.pago),
    igualAlDesconocido: true,
  },
  "queries.ts#contarCargosPorGenerar": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/queries")).contarCargosPorGenerar(ctx, { year: 2026, month: 2 }, { propertyId: ids.edificio });
    },
    rechazo: (r) => r === 0,
    exito: (r) => r === 1,
    igualAlDesconocido: true,
  },
  "queries.ts#generateRentCharges": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/queries")).generateRentCharges(ctx, { year: 2026, month: 2 }, { propertyId: ids.edificio });
    },
    rechazo: (r) => r === 0,
    exito: (r) => r === 1,
    igualAlDesconocido: true,
  },
  "queries.ts#createLease": {
    async ejecutar(ctx, ids) {
      return resultadoDeAlta(() => import("@/lib/queries").then((q) => q.createLease(ctx, terminosContrato(ids))));
    },
    rechazo: (r) => comoJson(r) === comoJson("RecursoNoExisteError: La unidad no existe"),
    exito: (r) => r === "LeaseOverlapError",
    igualAlDesconocido: true,
  },
  "queries.ts#startLease": {
    async ejecutar(ctx, ids) {
      return resultadoDeAlta(() =>
        import("@/lib/queries").then((q) =>
          q.startLease(ctx, { ...terminosContrato(ids), signedAt: new Date("2026-01-01"), depositReceived: true, advancePaid: true }),
        ),
      );
    },
    rechazo: (r) => comoJson(r) === comoJson("RecursoNoExisteError: La unidad no existe"),
    exito: (r) => r === "LeaseOverlapError",
    igualAlDesconocido: true,
  },
  "queries.ts#getDepositRows": {
    async ejecutar(ctx, ids) {
      return (await import("@/lib/queries")).getDepositRows(ctx, { propertyId: ids.edificio });
    },
    rechazo: (r) => (r as unknown[]).length === 0,
    exito: (r, { a }) => contiene(r, a.ids.contrato),
    igualAlDesconocido: true,
  },
  ...CASOS_SUNAT,
  "arranque.ts#contarContratosActivos": {
    async ejecutar(ctx) {
      return (await import("@/lib/arranque")).contarContratosActivos(ctx);
    },
    // Cada grupo tiene un solo contrato activo: contar el de A daria 2.
    rechazo: (r) => r === 1,
    exito: (r) => r === 1,
  },
};

import type { ContextoGrupo } from "@/lib/grupo";
import { CASOS_SUNAT } from "./casos-sunat";
import type { Mundo } from "./dos-grupos";

/** Ids que se le pasan a la funcion: los del otro grupo, o inventados para comparar la respuesta. */
export type IdsCaso = { edificio: string; unidad: string };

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
const datosUnidad = { label: "CASO-1", floor: null, bedrooms: null, area: null, notes: null };

const datosMasivo = { desde: 9, hasta: 9, porPiso: 1 };

const comoJson = (valor: unknown) => JSON.stringify(valor);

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

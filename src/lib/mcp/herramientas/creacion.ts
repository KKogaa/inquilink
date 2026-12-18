import { z } from "zod";
import { assertSameProperty, currencySchema, docTypeSchema, paymentMethodSchema, tenantSchema } from "../../domain";
import { getLeaseFormOptions, newLeaseSchema } from "../../contratos";
import type { ContextoGrupo } from "../../grupo";
import { startLease } from "../../queries";
import { pagoSunatSchema, registrarPago1683 } from "../../sunat-pago";
import { createTenant, getTenantRosters } from "../../tenants";
import { dinero } from "../dinero";
import { definirEscritura, ErrorHerramienta } from "../herramienta";

const NOTA_CREACION =
  " Sin confirmar: true solo muestra la vista previa y no guarda nada." +
  " Los ids salen de listar_edificios, listar_unidades y listar_inquilinos." +
  " Los montos van como decimal con punto (\"1250.50\") y PEN y USD nunca se mezclan.";

function validar<S extends z.ZodType>(esquema: S, datos: unknown): z.output<S> {
  const analizado = esquema.safeParse(datos);
  if (!analizado.success) throw new ErrorHerramienta(analizado.error.issues[0]?.message ?? "Datos invalidos");
  return analizado.data;
}

async function edificioDelGrupo(ctx: ContextoGrupo, edificioId: string) {
  const [edificio] = await getTenantRosters(ctx, { propertyId: edificioId });
  if (!edificio) throw new ErrorHerramienta("El edificio no existe");
  return edificio;
}

export const crearInquilino = definirEscritura({
  nombre: "crear_inquilino",
  titulo: "Crear inquilino",
  descripcion:
    "Da de alta un inquilino en un edificio. El documento no puede repetirse dentro del edificio;" +
    " DNI lleva 8 digitos y RUC 11." +
    NOTA_CREACION,
  entrada: z.object({
    edificioId: z.string().min(1, "Indica el edificio").describe("Id del edificio (de listar_edificios)"),
    nombreCompleto: z.string().describe("Nombre completo"),
    tipoDocumento: docTypeSchema.describe("DNI, CE, PASAPORTE o RUC"),
    numeroDocumento: z.string().describe("Numero de documento"),
    telefono: z.string().optional(),
    correo: z.string().optional(),
    notas: z.string().optional(),
  }),
  destructiva: false,
  idempotente: false,
  async preparar(args, ctx) {
    const datos = validar(tenantSchema, {
      fullName: args.nombreCompleto,
      docType: args.tipoDocumento,
      docNumber: args.numeroDocumento,
      phone: args.telefono,
      email: args.correo,
      notes: args.notas,
    });
    const edificio = await edificioDelGrupo(ctx, args.edificioId);
    const repetido = edificio.tenants.some((t) => t.docNumber === datos.docNumber);
    if (repetido) return { ok: false, error: "Ya existe un inquilino con ese documento en este edificio" };
    return {
      ok: true,
      valor: {
        accion: "Crear inquilino",
        edificioId: edificio.id,
        edificio: edificio.name,
        nombreCompleto: datos.fullName,
        tipoDocumento: datos.docType,
        numeroDocumento: datos.docNumber,
        telefono: datos.phone || null,
        correo: datos.email || null,
        notas: datos.notes || null,
        datos,
      },
    };
  },
  async aplicar(vista, ctx) {
    const resultado = await createTenant(ctx, vista.edificioId, vista.datos);
    if (!resultado.ok) return resultado;
    return { ok: true, valor: { guardado: true, edificio: vista.edificio, nombreCompleto: vista.nombreCompleto } };
  },
});

const checkbox = (valor: boolean) => (valor ? "on" : undefined);

export const crearContrato = definirEscritura({
  nombre: "crear_contrato",
  titulo: "Crear contrato",
  descripcion:
    "Firma un contrato de una unidad con un inquilino del mismo edificio. No puede solaparse con otro contrato" +
    " activo de la unidad. Con garantiaRecibida la garantia entra a la custodia (no es ingreso); con adelantoPagado" +
    " el mes por adelantado se registra como pago del alquiler del primer periodo (si es ingreso)." +
    " Montos en la moneda del contrato." +
    NOTA_CREACION,
  entrada: z.object({
    unidadId: z.string().min(1, "Elige la unidad").describe("Id de la unidad (de listar_unidades)"),
    inquilinoId: z.string().min(1, "Elige el inquilino").describe("Id del inquilino (de listar_inquilinos)"),
    fechaInicio: z.string().describe("Inicio del contrato (AAAA-MM-DD)"),
    fechaFin: z.string().optional().describe("Fin del contrato (AAAA-MM-DD); sin ella queda abierto"),
    fechaFirma: z.string().describe("Fecha de firma (AAAA-MM-DD)"),
    alquiler: z.string().describe('Alquiler mensual, decimal con punto, ej. "1250.50"'),
    moneda: currencySchema,
    diaVencimiento: z.number().int().describe("Dia del mes en que vence el alquiler (1 a 31)"),
    garantia: z.string().optional().describe("Monto de la garantia; vacio = sin garantia"),
    adelanto: z.string().optional().describe("Monto del mes por adelantado; vacio = sin adelanto"),
    garantiaRecibida: z.boolean().default(false).describe("true si la garantia se cobro a la firma"),
    adelantoPagado: z.boolean().default(false).describe("true si el adelanto se cobro a la firma"),
    metodo: paymentMethodSchema.default("TRANSFER").describe("Metodo de cobro de garantia/adelanto"),
  }),
  destructiva: false,
  idempotente: false,
  async preparar(args, ctx) {
    const datos = validar(newLeaseSchema, {
      unitId: args.unidadId,
      tenantId: args.inquilinoId,
      startDate: args.fechaInicio,
      endDate: args.fechaFin ?? "",
      signedAt: args.fechaFirma,
      rent: args.alquiler,
      currency: args.moneda,
      dueDay: args.diaVencimiento,
      deposit: args.garantia ?? "",
      advance: args.adelanto ?? "",
      depositReceived: checkbox(args.garantiaRecibida),
      advancePaid: checkbox(args.adelantoPagado),
      method: args.metodo,
    });
    if (args.garantiaRecibida && datos.depositCents <= 0) {
      return { ok: false, error: "Indica el monto de la garantia para registrarla como recibida" };
    }
    if (args.adelantoPagado && datos.advanceCents <= 0) {
      return { ok: false, error: "Indica el monto del adelanto para registrarlo como pagado" };
    }

    const edificios = await getLeaseFormOptions(ctx);
    const unidad = edificios.flatMap((e) => e.units.map((u) => ({ ...u, edificio: e }))).find((u) => u.id === datos.unitId);
    if (!unidad) return { ok: false, error: "La unidad no existe" };
    const inquilino = edificios
      .flatMap((e) => e.tenants.map((t) => ({ ...t, edificio: e })))
      .find((t) => t.id === datos.tenantId);
    if (!inquilino) return { ok: false, error: "El inquilino no existe" };
    assertSameProperty(unidad.edificio.id, inquilino.edificio.id);

    return {
      ok: true,
      valor: {
        accion: "Crear contrato",
        edificio: unidad.edificio.name,
        unidad: unidad.label,
        inquilino: inquilino.fullName,
        fechaInicio: args.fechaInicio,
        fechaFin: args.fechaFin ?? null,
        fechaFirma: args.fechaFirma,
        diaVencimiento: datos.dueDay,
        alquiler: dinero(datos.rentCents, datos.currency),
        garantia: dinero(datos.depositCents, datos.currency),
        adelanto: dinero(datos.advanceCents, datos.currency),
        garantiaRecibidaALaFirma: datos.depositReceived && datos.depositCents > 0,
        adelantoPagadoALaFirma: datos.advancePaid && datos.advanceCents > 0,
        datos,
      },
    };
  },
  async aplicar(vista, ctx) {
    const contrato = await startLease(ctx, vista.datos);
    return { ok: true, valor: { guardado: true, contratoId: contrato.id, unidad: vista.unidad, inquilino: vista.inquilino } };
  },
});

export const registrarPago1683Herramienta = definirEscritura({
  nombre: "registrar_pago_1683",
  titulo: "Registrar pago del formulario 1683",
  descripcion:
    "Registra un pago hecho a SUNAT con el formulario 1683 (renta de primera categoria) de un periodo (AAAA-MM)," +
    " con el numero de orden de la constancia. Solo crea: no edita ni borra pagos. El edificio es opcional." +
    NOTA_CREACION,
  entrada: z.object({
    periodo: z.string().describe("Periodo que se paga (AAAA-MM)"),
    moneda: currencySchema,
    monto: z.string().describe('Monto pagado a SUNAT, decimal con punto, ej. "85.00"'),
    fechaPago: z.string().describe("Fecha de pago (AAAA-MM-DD)"),
    numeroOrden: z.string().describe("Numero de orden de la constancia"),
    edificioId: z.string().min(1).optional().describe("Id del edificio al que corresponde (de listar_edificios)"),
  }),
  destructiva: false,
  idempotente: false,
  async preparar(args, ctx) {
    const datos = validar(pagoSunatSchema, {
      periodo: args.periodo,
      currency: args.moneda,
      amountCents: args.monto,
      paidAt: args.fechaPago,
      numeroOrden: args.numeroOrden,
      propertyId: args.edificioId,
    });
    const edificio = datos.propertyId ? await edificioDelGrupo(ctx, datos.propertyId) : null;
    return {
      ok: true,
      valor: {
        accion: "Registrar pago 1683",
        periodo: args.periodo,
        fechaPago: args.fechaPago,
        numeroOrden: datos.numeroOrden,
        monto: dinero(datos.amountCents, datos.currency),
        edificio: edificio?.name ?? null,
        datos,
      },
    };
  },
  async aplicar(vista, ctx) {
    if (!(await registrarPago1683(ctx, vista.datos))) return { ok: false, error: "El edificio no existe" };
    return { ok: true, valor: { guardado: true, periodo: vista.periodo, monto: vista.monto, numeroOrden: vista.numeroOrden } };
  },
});

import { z } from "zod";
import { getLeaseDetail } from "../../contratos";
import { currencySchema, depositHeldCents, depositMovementTypeSchema, paymentMethodSchema } from "../../domain";
import type { ContextoGrupo } from "../../grupo";
import {
  guardarMovimientoGarantia,
  movimientoGarantiaSchema,
  prepararMovimientoGarantia,
} from "../../garantia";
import { guardarPago, pagoSchema, prepararPago } from "../../pagos";
import { parsePeriodKey } from "../../period";
import { contarCargosPorGenerar, generateRentCharges } from "../../queries";
import { guardarSalida, prepararSalida, salidaSchema } from "../../salida";
import { dia, dinero } from "../dinero";
import { definirEscritura, ErrorHerramienta, type ResultadoMcp } from "../herramienta";

const NOTA_ESCRITURA =
  " Sin confirmar: true solo muestra la vista previa y no guarda nada." +
  " El monto va como decimal con punto (\"1250.50\") en la moneda del contrato; sale en centimos (cents)." +
  " PEN y USD nunca se mezclan. El id del contrato sale de listar_contratos.";

const contratoId = z.string().min(1, "Indica el contrato").describe("Id del contrato (de listar_contratos)");
const fecha = (descripcion: string) => z.string().describe(`${descripcion} (AAAA-MM-DD)`);
const monto = z.string().describe('Monto decimal con punto, ej. "1250.50"');

/** Misma validacion que la Server Action: el esquema de dominio decide, no el de la herramienta. */
function validar<S extends z.ZodType>(esquema: S, datos: unknown): z.output<S> {
  const analizado = esquema.safeParse(datos);
  if (!analizado.success) throw new ErrorHerramienta(analizado.error.issues[0]?.message ?? "Datos invalidos");
  return analizado.data;
}

async function resumenContrato(ctx: ContextoGrupo, id: string) {
  const contrato = await getLeaseDetail(ctx, id);
  if (!contrato) throw new ErrorHerramienta("El contrato no existe");
  return {
    id: contrato.id,
    edificio: contrato.unit.property.name,
    unidad: contrato.unit.label,
    inquilino: contrato.tenant.fullName,
    estado: contrato.status,
    moneda: contrato.currency,
    garantiaEnCustodia: dinero(
      depositHeldCents(contrato.depositMovements.filter((m) => m.currency === contrato.currency)),
      contrato.currency,
    ),
  };
}

function fallo<T>(error: string): ResultadoMcp<T> {
  return { ok: false, error };
}

export const registrarPago = definirEscritura({
  nombre: "registrar_pago",
  titulo: "Registrar pago de alquiler",
  descripcion:
    "Registra un pago de alquiler contra un contrato y un periodo (AAAA-MM). Se imputa al cargo de alquiler de ese" +
    " periodo si ya existe; la moneda debe ser la del cargo o, sin cargo, la del contrato." +
    NOTA_ESCRITURA,
  entrada: z.object({
    contratoId,
    periodo: z.string().describe("Periodo que se paga (AAAA-MM)"),
    fechaPago: fecha("Fecha en que se pago"),
    monto,
    moneda: currencySchema,
    metodo: paymentMethodSchema.describe("CASH, TRANSFER, YAPE, PLIN, DEPOSIT (deposito bancario) u OTHER"),
    referencia: z.string().optional().describe("Numero de operacion u otra referencia"),
  }),
  destructiva: false,
  idempotente: false,
  async preparar(args, ctx) {
    const entrada = validar(pagoSchema, {
      leaseId: args.contratoId,
      period: args.periodo,
      paidAt: args.fechaPago,
      amount: args.monto,
      currency: args.moneda,
      method: args.metodo,
      reference: args.referencia,
    });
    const pago = await prepararPago(ctx, entrada);
    if (!pago.ok) return pago;
    const contrato = await resumenContrato(ctx, pago.valor.leaseId);
    return {
      ok: true,
      valor: {
        ...pago.valor,
        accion: "Registrar pago de alquiler",
        contrato,
        monto: dinero(pago.valor.amountCents, pago.valor.currency),
        periodo: `${pago.valor.periodYear}-${String(pago.valor.periodMonth).padStart(2, "0")}`,
        imputadoACargoExistente: pago.valor.chargeId !== null,
      },
    };
  },
  async aplicar(vista, ctx) {
    if (!(await guardarPago(ctx, vista))) return fallo("El contrato no existe");
    return { ok: true, valor: { guardado: true, monto: vista.monto, periodo: vista.periodo, contratoId: vista.leaseId } };
  },
});

export const registrarMovimientoGarantia = definirEscritura({
  nombre: "registrar_movimiento_garantia",
  titulo: "Registrar movimiento de garantia",
  descripcion:
    "Registra un movimiento de la garantia (no es ingreso ni entra en la cobranza): RECEIVED (recibida)," +
    " REFUNDED (devuelta al inquilino) o RETAINED (retenida por el dueno). Devolver o retener no puede pasar" +
    " de lo que hay en custodia; la moneda es la del contrato. Mueve dinero fuera de la custodia: revisa la vista previa." +
    NOTA_ESCRITURA,
  entrada: z.object({
    contratoId,
    tipo: depositMovementTypeSchema,
    fecha: fecha("Fecha del movimiento"),
    monto,
    metodo: paymentMethodSchema.describe("CASH, TRANSFER, YAPE, PLIN, DEPOSIT (deposito bancario) u OTHER"),
    referencia: z.string().optional().describe("Numero de operacion u otra referencia"),
    motivo: z.string().optional().describe("Motivo, sobre todo al retener (descuento por danos, deuda...)"),
  }),
  destructiva: true,
  idempotente: false,
  async preparar(args, ctx) {
    const entrada = validar(movimientoGarantiaSchema, {
      leaseId: args.contratoId,
      type: args.tipo,
      occurredAt: args.fecha,
      amount: args.monto,
      method: args.metodo,
      reference: args.referencia,
      reason: args.motivo,
    });
    const movimiento = await prepararMovimientoGarantia(ctx, entrada);
    if (!movimiento.ok) return movimiento;
    const contrato = await resumenContrato(ctx, movimiento.valor.leaseId);
    return {
      ok: true,
      valor: {
        ...movimiento.valor,
        accion: "Registrar movimiento de garantia",
        contrato,
        monto: dinero(movimiento.valor.amountCents, movimiento.valor.currency),
      },
    };
  },
  async aplicar(vista, ctx) {
    if (!(await guardarMovimientoGarantia(ctx, vista))) return fallo("El contrato no existe");
    return { ok: true, valor: { guardado: true, tipo: vista.type, monto: vista.monto, contratoId: vista.leaseId } };
  },
});

export const registrarSalida = definirEscritura({
  nombre: "registrar_salida",
  titulo: "Registrar salida del inquilino",
  descripcion:
    "Cierra el contrato (estado ENDED) con la fecha en que el inquilino entrego la unidad y, opcional, la fecha del" +
    " preaviso. Con esas fechas se decide si la garantia se devuelve o se retiene (ver_contrato muestra la liquidacion)." +
    " Termina el contrato: revisa la vista previa." +
    NOTA_ESCRITURA,
  entrada: z.object({
    contratoId,
    fechaSalida: fecha("Fecha de entrega de la unidad"),
    fechaPreaviso: fecha("Fecha en que el inquilino aviso que se iba").optional(),
  }),
  destructiva: true,
  idempotente: true,
  async preparar(args, ctx) {
    const entrada = validar(salidaSchema, {
      leaseId: args.contratoId,
      movedOutAt: args.fechaSalida,
      noticeGivenAt: args.fechaPreaviso,
    });
    const salida = await prepararSalida(ctx, entrada);
    if (!salida.ok) return salida;
    const contrato = await resumenContrato(ctx, salida.valor.leaseId);
    return {
      ok: true,
      valor: {
        ...salida.valor,
        accion: "Registrar salida y terminar el contrato",
        contrato,
        fechaSalida: salida.valor.movedOutAt,
        fechaPreaviso: dia(salida.valor.noticeGivenAt),
        fechaFinContrato: dia(salida.valor.endDate),
        estadoResultante: "ENDED",
      },
    };
  },
  async aplicar(vista, ctx) {
    if (!(await guardarSalida(ctx, vista))) return fallo("El contrato no existe");
    return { ok: true, valor: { guardado: true, contratoId: vista.leaseId, estado: "ENDED" } };
  },
});

export const generarCargos = definirEscritura({
  nombre: "generar_cargos",
  titulo: "Generar cargos de alquiler",
  descripcion:
    "Crea el cargo de alquiler del periodo (AAAA-MM) para cada contrato activo vigente que aun no lo tenga." +
    " Es idempotente: repetirlo no duplica. Sin edificioId genera para todos los edificios (de listar_edificios)." +
    " Sin confirmar: true solo cuenta cuantos cargos crearia.",
  entrada: z.object({
    periodo: z.string().describe("Periodo (AAAA-MM)"),
    edificioId: z.string().min(1).optional().describe("Id del edificio (de listar_edificios); sin el, todos"),
  }),
  destructiva: false,
  idempotente: true,
  async preparar({ periodo, edificioId }, ctx) {
    const period = parsePeriodKey(periodo);
    if (!period) return { ok: false, error: "Periodo invalido" };
    const cargosPorGenerar = await contarCargosPorGenerar(ctx, period, { propertyId: edificioId });
    return {
      ok: true,
      valor: { accion: "Generar cargos de alquiler", periodo, edificioId: edificioId ?? null, cargosPorGenerar, period },
    };
  },
  async aplicar(vista, ctx) {
    const generados = await generateRentCharges(ctx, vista.period, { propertyId: vista.edificioId ?? undefined });
    return { ok: true, valor: { cargosGenerados: generados, periodo: vista.periodo } };
  },
});

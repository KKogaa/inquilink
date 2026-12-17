import { describe, expect, it } from "vitest";
import { anioSchema, csvDePagos, rangoDelAnio, type PagoAnual } from "../resumen-anual";

const pago: PagoAnual = {
  paidAt: new Date("2026-03-05"),
  amountCents: 125050,
  currency: "PEN",
  method: "TRANSFER",
  reference: "OP-001",
  charge: { type: "RENT", periodYear: 2026, periodMonth: 3 },
  lease: {
    unit: { label: "201", property: { name: "Edificio Peña" } },
    tenant: { fullName: "Inquilino de Prueba", docType: "DNI", docNumber: "00000000" },
  },
};

function filas(pagos: PagoAnual[]): string[] {
  return csvDePagos(pagos).replace("\uFEFF", "").split("\r\n").filter(Boolean);
}

describe("csvDePagos", () => {
  it("escribe una fila por pago con todas las columnas", () => {
    expect(filas([pago])[1]).toBe(
      "2026-03-05,Edificio Peña,201,Inquilino de Prueba,DNI 00000000,Alquiler,2026-03,1250.50,PEN,Transferencia,OP-001",
    );
  });

  it("sin pagos deja solo el encabezado, con BOM", () => {
    expect(csvDePagos([]).startsWith("\uFEFFFecha de pago,")).toBe(true);
    expect(filas([])).toHaveLength(1);
  });

  it("deja vacios el cargo, el periodo, el documento y la referencia que no existen", () => {
    const suelto: PagoAnual = {
      ...pago,
      currency: "USD",
      charge: null,
      reference: null,
      lease: { ...pago.lease, tenant: { ...pago.lease.tenant, docNumber: null } },
    };
    expect(filas([suelto])[1]).toBe(
      "2026-03-05,Edificio Peña,201,Inquilino de Prueba,,,,1250.50,USD,Transferencia,",
    );
  });

  it("escapa comas y comillas y neutraliza formulas", () => {
    const fila = filas([{ ...pago, reference: '=HYPERLINK("x","y")' }])[1];
    expect(fila).toContain(`"'=HYPERLINK(""x"",""y"")"`);
  });
});

describe("año", () => {
  it("corta el año en UTC", () => {
    expect(rangoDelAnio(2026)).toEqual({ gte: new Date("2026-01-01"), lt: new Date("2027-01-01") });
  });

  it("solo acepta un año de cuatro cifras", () => {
    expect(anioSchema.safeParse(null).success).toBe(false);
    expect(anioSchema.safeParse("abc").success).toBe(false);
    expect(anioSchema.safeParse("26").success).toBe(false);
    expect(anioSchema.parse("2026")).toBe(2026);
  });
});

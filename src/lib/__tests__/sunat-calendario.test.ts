import { describe, expect, it } from "vitest";
import {
  anioSchema,
  fechaOpcionalSchema,
  rucSchema,
  textoVencimiento,
  ultimoDigitoRuc,
} from "../sunat-calendario";

describe("RUC", () => {
  it("acepta 11 digitos y expone el ultimo", () => {
    const ruc = rucSchema.parse(" 10000000007 ");
    expect(ruc).toBe("10000000007");
    expect(ultimoDigitoRuc(ruc)).toBe("7");
  });

  it.each(["", "1000000000", "100000000077", "1000000000a"])("rechaza %j", (valor) => {
    expect(rucSchema.safeParse(valor).success).toBe(false);
  });
});

describe("fecha de vencimiento", () => {
  it("un campo vacio queda sin fecha", () => {
    expect(fechaOpcionalSchema.parse("")).toBeNull();
    expect(textoVencimiento(null)).toBe("sin fecha");
  });

  it("conserva el dia ingresado", () => {
    expect(fechaOpcionalSchema.parse("2027-01-18")?.toISOString()).toBe("2027-01-18T00:00:00.000Z");
  });

  it("rechaza fechas inexistentes", () => {
    expect(fechaOpcionalSchema.safeParse("2026-02-30").success).toBe(false);
  });

  it("valida el anio", () => {
    expect(anioSchema.parse("2026")).toBe(2026);
    expect(anioSchema.safeParse(undefined).success).toBe(false);
  });
});

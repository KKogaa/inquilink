import { describe, expect, it } from "vitest";
import { textoVencimiento } from "../sunat-calendario";
import { cronogramaPublicado, fechaCronograma1683, grupoRuc } from "../sunat-cronograma";

const ruc = (digito: number) => `2060000000${digito}`;

// Filas copiadas de la tabla de SUNAT 2026: [mes, fecha del grupo 0, 1, 2-3, 4-5, 6-7, 8-9].
const TABLA: [number, string[]][] = [
  [1, ["02-16", "02-17", "02-18", "02-19", "02-20", "02-23"]],
  [2, ["03-16", "03-17", "03-18", "03-19", "03-20", "03-23"]],
  [3, ["04-17", "04-20", "04-21", "04-22", "04-23", "04-24"]],
  [4, ["05-18", "05-19", "05-20", "05-21", "05-22", "05-25"]],
  [5, ["06-15", "06-16", "06-17", "06-18", "06-19", "06-22"]],
  [6, ["07-15", "07-16", "07-17", "07-20", "07-21", "07-22"]],
  [7, ["08-18", "08-19", "08-20", "08-21", "08-24", "08-25"]],
  [8, ["09-15", "09-16", "09-17", "09-18", "09-21", "09-22"]],
  [9, ["10-16", "10-19", "10-20", "10-21", "10-22", "10-23"]],
  [10, ["11-16", "11-17", "11-18", "11-19", "11-20", "11-23"]],
  [11, ["12-17", "12-18", "12-21", "12-22", "12-23", "12-24"]],
  [12, ["01-18", "01-19", "01-20", "01-21", "01-22", "01-25"]],
];
const GRUPO_DE_DIGITO = [0, 1, 2, 2, 3, 3, 4, 4, 5, 5];

describe("cronograma 1683 de SUNAT", () => {
  it("noviembre 2026 con RUC terminado en 0 vence el 17 de diciembre", () => {
    expect(fechaCronograma1683(ruc(0), 2026, 11)).toEqual(new Date("2026-12-17"));
  });

  it("diciembre 2026 con RUC terminado en 3 vence el 20 de enero de 2027", () => {
    expect(fechaCronograma1683(ruc(3), 2026, 12)).toEqual(new Date("2027-01-20"));
  });

  it.each(TABLA)("periodo %i de 2026 coincide con la tabla en los 10 digitos", (mes, fechas) => {
    for (let digito = 0; digito <= 9; digito++) {
      const dia = fechas[GRUPO_DE_DIGITO[digito]];
      const anio = mes === 12 ? 2027 : 2026;
      expect(fechaCronograma1683(ruc(digito), 2026, mes)).toEqual(new Date(`${anio}-${dia}`));
    }
  });

  it("devuelve null sin RUC valido o sin cronograma publicado", () => {
    expect(fechaCronograma1683("", 2026, 1)).toBeNull();
    expect(fechaCronograma1683(ruc(0), 2027, 1)).toBeNull();
    expect(grupoRuc("")).toBeNull();
  });

  it("textoVencimiento avisa solo cuando hay RUC y el anio no esta publicado", () => {
    expect(cronogramaPublicado(2026)).toBe(true);
    expect(cronogramaPublicado(2027)).toBe(false);
    expect(textoVencimiento(null, { year: 2027, tieneRuc: true })).toBe(
      "SUNAT aun no publica el cronograma de ese mes",
    );
    expect(textoVencimiento(null, { year: 2027, tieneRuc: false })).toBe("sin fecha");
    expect(textoVencimiento(null, { year: 2026, tieneRuc: true })).toBe("sin fecha");
  });
});

import { describe, expect, it } from "vitest";
import { vencimientosDelAnio } from "../sunat-cronograma";

describe("vencimientosDelAnio", () => {
  it("calcula los 12 meses con el RUC y marca los cambiados a mano", () => {
    const manual = new Date("2026-03-30");
    const meses = vencimientosDelAnio("20123456789", 2026, new Map([[3, manual]]));
    expect(meses).toHaveLength(12);
    expect(meses[0].calculada).toEqual(new Date("2026-02-23"));
    expect(meses[2].manual).toEqual(manual);
    expect(meses[2].calculada).toEqual(new Date("2026-04-24"));
    expect(meses[0].manual).toBeNull();
  });

  it("sin RUC o sin cronograma publicado no hay fecha calculada", () => {
    expect(vencimientosDelAnio(null, 2026, new Map()).every((m) => m.calculada === null)).toBe(true);
    expect(vencimientosDelAnio("20123456789", 2030, new Map()).every((m) => m.calculada === null)).toBe(true);
  });
});

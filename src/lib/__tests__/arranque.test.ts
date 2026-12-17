import { describe, expect, it } from "vitest";
import { etapaArranque, mostrarSoloGuia } from "../arranque";

describe("etapaArranque", () => {
  it("pide crear el primer edificio cuando no hay ninguno", () => {
    expect(etapaArranque(0, 0)).toBe("SIN_EDIFICIOS");
  });

  it("pide iniciar un contrato cuando hay edificios sin contratos activos", () => {
    expect(etapaArranque(2, 0)).toBe("SIN_CONTRATOS");
  });

  it("muestra la cobranza cuando hay contratos activos", () => {
    expect(etapaArranque(1, 1)).toBe("COBRANDO");
  });
});

describe("mostrarSoloGuia", () => {
  it("oculta el tablero sin edificios", () => {
    expect(mostrarSoloGuia("SIN_EDIFICIOS", false, 0, 0)).toBe(true);
  });

  it("oculta el tablero sin contratos ni historial", () => {
    expect(mostrarSoloGuia("SIN_CONTRATOS", false, 0, 0)).toBe(true);
  });

  it("conserva el tablero si quedan pagos o garantias", () => {
    expect(mostrarSoloGuia("SIN_CONTRATOS", false, 1, 0)).toBe(false);
    expect(mostrarSoloGuia("SIN_CONTRATOS", false, 0, 1)).toBe(false);
  });

  it("conserva las pestanas al filtrar por edificio", () => {
    expect(mostrarSoloGuia("SIN_CONTRATOS", true, 0, 0)).toBe(false);
  });

  it("muestra el tablero cuando se esta cobrando", () => {
    expect(mostrarSoloGuia("COBRANDO", false, 0, 0)).toBe(false);
  });
});

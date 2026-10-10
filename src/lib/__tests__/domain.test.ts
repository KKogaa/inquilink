import { describe, expect, it } from "vitest";
import {
  assertSameProperty,
  chargeStatus,
  CrossPropertyLeaseError,
  depositHeldCents,
  depositSettlement,
  depositState,
} from "../domain";
import { parseAmountToCents, formatMoney } from "../money";
import { addMonths, dueDateFor, parsePeriodKey, periodKey } from "../period";

describe("money", () => {
  it("convierte montos a centimos", () => {
    expect(parseAmountToCents("1200")).toBe(120000);
    expect(parseAmountToCents("1,250.50")).toBe(125050);
    expect(parseAmountToCents(650.5)).toBe(65050);
  });

  it("rechaza montos invalidos", () => {
    expect(() => parseAmountToCents("abc")).toThrow();
    expect(() => parseAmountToCents("10.999")).toThrow();
    expect(() => parseAmountToCents("-50")).toThrow();
  });

  it("formatea en soles y dolares", () => {
    expect(formatMoney(180000, "PEN")).toContain("1,800.00");
    expect(formatMoney(65000, "USD")).toContain("650.00");
  });
});

describe("chargeStatus", () => {
  const due = new Date("2026-09-05T00:00:00Z");
  const before = new Date("2026-09-01T00:00:00Z");
  const after = new Date("2026-09-10T00:00:00Z");

  it("marca pagado cuando se cubre el total", () => {
    expect(chargeStatus(1000, 1000, due, before)).toBe("PAID");
    expect(chargeStatus(1000, 1200, due, after)).toBe("PAID");
  });

  it("marca vencido solo si paso la fecha y falta saldo", () => {
    expect(chargeStatus(1000, 400, due, after)).toBe("OVERDUE");
    expect(chargeStatus(1000, 400, due, before)).toBe("PARTIAL");
    expect(chargeStatus(1000, 0, due, before)).toBe("PENDING");
  });
});

describe("period", () => {
  it("ida y vuelta con la clave del periodo", () => {
    expect(periodKey({ year: 2026, month: 9 })).toBe("2026-09");
    expect(parsePeriodKey("2026-09")).toEqual({ year: 2026, month: 9 });
    expect(parsePeriodKey("2026-13")).toBeNull();
    expect(parsePeriodKey("bad")).toBeNull();
  });

  it("ajusta vencimientos a meses cortos", () => {
    expect(dueDateFor({ year: 2026, month: 2 }, 31).toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(dueDateFor({ year: 2026, month: 9 }, 5).toISOString()).toBe("2026-09-05T00:00:00.000Z");
  });

  it("suma y resta meses cruzando el ano", () => {
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
  });
});

describe("assertSameProperty", () => {
  it("acepta unidad e inquilino del mismo edificio", () => {
    expect(() => assertSameProperty("edificio-1", "edificio-1")).not.toThrow();
  });

  it("rechaza un contrato que cruza edificios", () => {
    expect(() => assertSameProperty("edificio-1", "edificio-2")).toThrow(CrossPropertyLeaseError);
  });
});

describe("garantia", () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  it("el saldo en custodia resta lo devuelto y lo retenido", () => {
    expect(
      depositHeldCents([
        { type: "RECEIVED", amountCents: 180000 },
        { type: "REFUNDED", amountCents: 100000 },
        { type: "RETAINED", amountCents: 30000 },
      ]),
    ).toBe(50000);
  });

  it("distingue por recibir, incompleta y en custodia", () => {
    const state = (heldCents: number) =>
      depositState({ agreedCents: 180000, heldCents, movedOut: false });
    expect(state(0)).toBe("PENDING");
    expect(state(90000)).toBe("PARTIAL");
    expect(state(180000)).toBe("HELD");
  });

  it("tras la salida queda por liquidar hasta que el saldo llega a cero", () => {
    expect(depositState({ agreedCents: 180000, heldCents: 180000, movedOut: true })).toBe(
      "TO_SETTLE",
    );
    expect(depositState({ agreedCents: 180000, heldCents: 0, movedOut: true })).toBe("SETTLED");
  });

  it("devuelve la garantia si cumplio el plazo y el preaviso", () => {
    const result = depositSettlement({
      heldCents: 180000,
      debtCents: 0,
      endDate: day("2026-12-31"),
      noticeDays: 30,
      noticeGivenAt: day("2026-11-20"),
      movedOutAt: day("2026-12-31"),
    });
    expect(result.onTime).toBe(true);
    expect(result.refundCents).toBe(180000);
    expect(result.retainCents).toBe(0);
  });

  it("retiene la garantia si se va antes del fin del contrato", () => {
    const result = depositSettlement({
      heldCents: 180000,
      debtCents: 0,
      endDate: day("2026-12-31"),
      noticeDays: 30,
      noticeGivenAt: day("2026-08-01"),
      movedOutAt: day("2026-10-31"),
    });
    expect(result.onTime).toBe(false);
    expect(result.refundCents).toBe(0);
    expect(result.retainCents).toBe(180000);
    expect(result.reasons).toContain("Se fue antes del fin del contrato");
  });

  it("retiene la garantia si no aviso con el preaviso pactado", () => {
    const result = depositSettlement({
      heldCents: 180000,
      debtCents: 0,
      endDate: day("2026-12-31"),
      noticeDays: 30,
      noticeGivenAt: day("2026-12-20"),
      movedOutAt: day("2026-12-31"),
    });
    expect(result.onTime).toBe(false);
    expect(result.reasons[0]).toContain("11 dias");
  });

  it("descuenta la deuda pendiente aunque se haya ido en fecha", () => {
    const result = depositSettlement({
      heldCents: 180000,
      debtCents: 50000,
      endDate: day("2026-12-31"),
      noticeDays: 30,
      noticeGivenAt: day("2026-11-01"),
      movedOutAt: day("2026-12-31"),
    });
    expect(result.refundCents).toBe(130000);
    expect(result.retainCents).toBe(50000);
  });

  it("nunca devuelve mas de lo que hay en custodia si la deuda lo supera", () => {
    const result = depositSettlement({
      heldCents: 180000,
      debtCents: 400000,
      endDate: null,
      noticeDays: 0,
      noticeGivenAt: null,
      movedOutAt: day("2026-12-31"),
    });
    expect(result.refundCents).toBe(0);
    expect(result.retainCents).toBe(180000);
  });
});

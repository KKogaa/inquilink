import { describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({ db: {} }));

const { paymentBehavior } = await import("../inquilino-historial");

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const NOW = new Date("2026-06-20T15:00:00.000Z");

function rent(month: number, payments: { at: string; cents: number; currency?: string }[] = [], over = {}) {
  return {
    type: "RENT",
    periodYear: 2026,
    periodMonth: month,
    dueDate: day(`2026-0${month}-05`),
    amountCents: 100000,
    currency: "PEN",
    payments: payments.map((p) => ({
      paidAt: new Date(p.at),
      amountCents: p.cents,
      currency: p.currency ?? "PEN",
    })),
    ...over,
  };
}

const lease = (charges: ReturnType<typeof rent>[], extra = {}) => ({
  status: "ACTIVE",
  charges,
  payments: [] as never[],
  depositMovements: [] as never[],
  ...extra,
});

describe("paymentBehavior", () => {
  it("calcula porcentaje a tiempo, atraso promedio y deuda vencida por moneda", () => {
    const [pen] = paymentBehavior(
      [
        lease([
          rent(1, [{ at: "2026-01-05T12:00:00Z", cents: 100000 }]),
          rent(2, [{ at: "2026-02-09T12:00:00Z", cents: 100000 }]),
          rent(3),
        ]),
      ],
      NOW,
    );
    expect(pen.dueCount).toBe(3);
    expect(pen.onTimeCount).toBe(1);
    expect(pen.onTimePercent).toBe(33);
    expect(pen.lateCount).toBe(2);
    expect(pen.averageDaysLate).toBe((4 + 107) / 2);
    expect(pen.overdueDebtCents).toBe(100000);
  });

  it("un cargo pagado en dos partes cuenta tarde, medido hasta el pago que lo completa", () => {
    const [pen] = paymentBehavior(
      [
        lease([
          rent(1, [
            { at: "2026-01-04T12:00:00Z", cents: 40000 },
            { at: "2026-01-08T12:00:00Z", cents: 60000 },
          ]),
        ]),
      ],
      NOW,
    );
    expect(pen.onTimeCount).toBe(0);
    expect(pen.averageDaysLate).toBe(3);
    expect(pen.overdueDebtCents).toBe(0);
  });

  it("un cargo impago vencido cuenta tarde hasta hoy y su saldo es deuda", () => {
    const [pen] = paymentBehavior([lease([rent(6, [{ at: "2026-06-01T12:00:00Z", cents: 30000 }], { dueDate: day("2026-06-10") })])], NOW);
    expect(pen.lateCount).toBe(1);
    expect(pen.averageDaysLate).toBe(10);
    expect(pen.overdueDebtCents).toBe(70000);
  });

  it("un pago sin chargeId del mismo contrato y periodo cuenta para el cargo RENT", () => {
    const [pen] = paymentBehavior(
      [
        lease([rent(1)], {
          payments: [
            { chargeId: null, periodYear: 2026, periodMonth: 1, paidAt: new Date("2026-01-03T12:00:00Z"), amountCents: 100000, currency: "PEN" },
          ],
        }),
      ],
      NOW,
    );
    expect(pen.onTimeCount).toBe(1);
    expect(pen.overdueDebtCents).toBe(0);
  });

  it("no mezcla monedas", () => {
    const rows = paymentBehavior(
      [
        lease([rent(1, [{ at: "2026-01-05T12:00:00Z", cents: 100000 }])]),
        lease([rent(1, [], { currency: "USD", amountCents: 50000 })]),
      ],
      NOW,
    );
    expect(rows.map((r) => r.currency)).toEqual(["PEN", "USD"]);
    expect(rows[0].onTimePercent).toBe(100);
    expect(rows[0].overdueDebtCents).toBe(0);
    expect(rows[1].onTimePercent).toBe(0);
    expect(rows[1].overdueDebtCents).toBe(50000);
  });

  it("solo RENT cuenta para la tasa, pero la deuda incluye todos los tipos", () => {
    const [pen] = paymentBehavior(
      [lease([rent(1, [{ at: "2026-01-05T12:00:00Z", cents: 100000 }]), rent(1, [], { type: "UTILITIES", amountCents: 8000 })])],
      NOW,
    );
    expect(pen.dueCount).toBe(1);
    expect(pen.overdueDebtCents).toBe(8000);
  });

  it("sin cargos vencidos no hay porcentaje", () => {
    expect(paymentBehavior([lease([rent(1, [], { dueDate: day("2026-06-20") })])], NOW)).toEqual([]);
    expect(paymentBehavior([lease([])], NOW)).toEqual([]);
  });

  it("compara fechas de Lima y no instantes UTC", () => {
    const [onTime] = paymentBehavior([lease([rent(1, [{ at: "2026-01-06T03:00:00Z", cents: 100000 }])])], NOW);
    expect(onTime.onTimeCount).toBe(1);
    const [late] = paymentBehavior([lease([rent(1, [{ at: "2026-01-06T06:00:00Z", cents: 100000 }])])], NOW);
    expect(late.averageDaysLate).toBe(1);
    const tonight = new Date("2026-06-06T03:00:00Z");
    expect(paymentBehavior([lease([rent(6, [], { dueDate: day("2026-06-05") })])], tonight)).toEqual([]);
  });

  it("informa la garantia retenida y devuelta de contratos terminados, sin sumarla a la deuda", () => {
    const [pen] = paymentBehavior(
      [
        lease([], {
          status: "ENDED",
          depositMovements: [
            { type: "RECEIVED", amountCents: 200000, currency: "PEN", reason: null },
            { type: "RETAINED", amountCents: 50000, currency: "PEN", reason: "Danos" },
            { type: "REFUNDED", amountCents: 150000, currency: "PEN", reason: null },
          ],
        }),
        lease([], { depositMovements: [{ type: "RETAINED", amountCents: 999, currency: "PEN", reason: "x" }] }),
      ],
      NOW,
    );
    expect(pen.retainedCents).toBe(50000);
    expect(pen.retainedReasons).toEqual(["Danos"]);
    expect(pen.refundedCents).toBe(150000);
    expect(pen.overdueDebtCents).toBe(0);
    expect(pen.dueCount).toBe(0);
  });
});

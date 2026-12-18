import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  chargePaidCents,
  CHARGE_STATUS_LABEL,
  CHARGE_TYPE_LABEL,
  chargeStatus,
  DEPOSIT_MOVEMENT_TYPE_LABEL,
  DOC_TYPE_LABEL,
  LEASE_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  type ChargeType,
  type Currency,
  type DepositMovementType,
  type DocType,
  type LeaseStatus,
  type PaymentMethod,
} from "@/lib/domain";
import { getTenantHistory, paymentBehavior, totalsByCurrency, type PaymentBehavior } from "@/lib/inquilino-historial";
import { formatMoney } from "@/lib/money";
import { formatDate, formatPeriod } from "@/lib/period";
import { currentRentCents } from "@/lib/renta-cambio";
import { contextoOAcceso } from "../acceso";

export default async function TenantHistoryPage({ params }: PageProps<"/inquilinos/[id]">) {
  const acceso = await contextoOAcceso();
  if ("denegado" in acceso) return acceso.denegado;
  const { ctx } = acceso;

  const { id } = await params;
  const history = await getTenantHistory(ctx, id);
  if (!history) notFound();

  const { tenant, otherRecords } = history;
  const totals = totalsByCurrency(tenant.leases);
  const behavior = paymentBehavior(tenant.leases);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{tenant.fullName}</h1>
        <p className="text-sm text-black/60 dark:text-white/60">
          {[
            tenant.property.name,
            `${DOC_TYPE_LABEL[tenant.docType as DocType]} ${tenant.docNumber ?? "—"}`,
            tenant.phone,
            tenant.email,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {otherRecords.map((record) => (
          <p key={record.id} className="text-sm">
            Mismo documento en otro edificio:{" "}
            <Link href={`/inquilinos/${record.id}`} className="underline">
              {record.fullName} — {record.property.name}
            </Link>
          </p>
        ))}
      </div>

      {totals.map((total) => (
        <dl key={total.currency} className="grid gap-3 text-sm sm:grid-cols-3">
          <Figure label={`Pagado (${total.currency})`} value={money(total.paidCents, total.currency)} />
          <Figure label={`Deuda (${total.currency})`} value={money(total.debtCents, total.currency)} />
          <Figure
            label={`Garantia en custodia (${total.currency})`}
            value={money(total.heldCents, total.currency)}
          />
        </dl>
      ))}

      <BehaviorSummary behavior={behavior} />

      {tenant.leases.length === 0 && (
        <p className="text-sm text-black/60 dark:text-white/60">
          Este inquilino todavia no tiene contratos.
        </p>
      )}

      {tenant.leases.map((lease) => (
        <LeaseHistory key={lease.id} lease={lease} />
      ))}
    </div>
  );
}

type Lease = NonNullable<Awaited<ReturnType<typeof getTenantHistory>>>["tenant"]["leases"][number];

function LeaseHistory({ lease }: { lease: Lease }) {
  const held = totalsByCurrency([lease])
    .filter((total) => lease.depositMovements.some((movement) => movement.currency === total.currency))
    .map((total) => money(total.heldCents, total.currency))
    .join(" · ");

  return (
    <section className="flex flex-col gap-4 border-t border-black/10 pt-6 dark:border-white/15">
      <div>
        <h2 className="text-lg font-medium">
          <Link
            href={`/edificios/${lease.unit.propertyId}/unidades/${lease.unit.id}`}
            className="underline"
          >
            {lease.unit.label}
          </Link>
        </h2>
        <p className="text-sm text-black/60 dark:text-white/60">
          {LEASE_STATUS_LABEL[lease.status as LeaseStatus]} · {formatDate(lease.startDate)} —{" "}
          {lease.endDate ? formatDate(lease.endDate) : "sin fecha de fin"} · Alquiler{" "}
          {money(currentRentCents(lease), lease.currency)}
        </p>
      </div>

      <Block title="Cargos" empty="Sin cargos." count={lease.charges.length}>
        {lease.charges.map((charge) => {
          const paidCents = chargePaidCents(charge);
          const status = chargeStatus(charge.amountCents, paidCents, charge.dueDate);
          return (
            <Item
              key={charge.id}
              title={`${chargeName(charge)} · ${CHARGE_STATUS_LABEL[status]}`}
              detail={`Vence ${formatDate(charge.dueDate)} · Pagado ${money(paidCents, charge.currency)}`}
              amount={money(charge.amountCents, charge.currency)}
            />
          );
        })}
      </Block>

      <Block title="Pagos" empty="Sin pagos registrados." count={lease.payments.length}>
        {lease.payments.map((payment) => (
          <Item
            key={payment.id}
            title={formatDate(payment.paidAt)}
            detail={[
              PAYMENT_METHOD_LABEL[payment.method as PaymentMethod],
              payment.charge && chargeName(payment.charge),
              payment.reference,
            ]
              .filter(Boolean)
              .join(" · ")}
            amount={money(payment.amountCents, payment.currency)}
          />
        ))}
      </Block>

      <Block
        title={held ? `Garantia — en custodia ${held}` : "Garantia"}
        empty="Sin movimientos de garantia."
        count={lease.depositMovements.length}
      >
        {lease.depositMovements.map((movement) => (
          <Item
            key={movement.id}
            title={`${DEPOSIT_MOVEMENT_TYPE_LABEL[movement.type as DepositMovementType]} — ${formatDate(movement.occurredAt)}`}
            detail={[PAYMENT_METHOD_LABEL[movement.method as PaymentMethod], movement.reason]
              .filter(Boolean)
              .join(" · ")}
            amount={money(movement.amountCents, movement.currency)}
          />
        ))}
      </Block>
    </section>
  );
}

function BehaviorSummary({ behavior }: { behavior: PaymentBehavior[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Comportamiento de pago</h2>
      {behavior.every((row) => row.dueCount === 0) && (
        <p className="text-sm text-black/60 dark:text-white/60">Aun no hay cargos vencidos</p>
      )}
      {behavior.map((row) => (
        <div key={row.currency} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{row.currency}</h3>
          <dl className="grid gap-3 text-sm sm:grid-cols-4">
            {row.dueCount > 0 && (
              <>
                <Figure label="Cargos de alquiler vencidos" value={String(row.dueCount)} />
                <Figure
                  label="Pagados a tiempo"
                  value={`${row.onTimeCount} de ${row.dueCount} (${row.onTimePercent}%)`}
                />
                <Figure
                  label="Atraso promedio"
                  value={row.averageDaysLate === null ? "—" : `${row.averageDaysLate} dias`}
                />
              </>
            )}
            <Figure label="Deuda vencida" value={money(row.overdueDebtCents, row.currency)} />
          </dl>
          {(row.retainedCents > 0 || row.refundedCents > 0) && (
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <Figure
                label="Garantia retenida"
                value={[money(row.retainedCents, row.currency), ...row.retainedReasons].join(" · ")}
              />
              <Figure
                label="Garantia devuelta"
                value={[money(row.refundedCents, row.currency), ...row.refundedReasons].join(" · ")}
              />
            </dl>
          )}
        </div>
      ))}
    </section>
  );
}

function money(cents: number, currency: string): string {
  return formatMoney(cents, currency as Currency);
}

function chargeName(charge: { type: string; periodYear: number; periodMonth: number }): string {
  const period = formatPeriod({ year: charge.periodYear, month: charge.periodMonth });
  return `${CHARGE_TYPE_LABEL[charge.type as ChargeType]} — ${period}`;
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-black/50 dark:text-white/50">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function Block({
  title,
  empty,
  count,
  children,
}: {
  title: string;
  empty: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {count === 0 ? (
        <p className="text-sm text-black/60 dark:text-white/60">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">{children}</ul>
      )}
    </div>
  );
}

function Item({ title, detail, amount }: { title: string; detail: string; amount: string }) {
  return (
    <li className="flex items-baseline justify-between gap-4 rounded-md border border-black/10 px-3 py-2 dark:border-white/15">
      <span>
        {title}
        <span className="block text-xs text-black/50 dark:text-white/50">{detail}</span>
      </span>
      <span className="font-medium tabular-nums">{amount}</span>
    </li>
  );
}

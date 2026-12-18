import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import { getLeaseDetail } from "@/lib/contratos";
import {
  CHARGE_TYPE_LABEL,
  chargePaidCents,
  DEPOSIT_MOVEMENT_TYPE_LABEL,
  depositHeldCents,
  LEASE_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  type ChargeType,
  type Currency,
  type DepositMovementType,
  type LeaseStatus,
  type PaymentMethod,
} from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { formatDate, formatPeriod } from "@/lib/period";
import { currentRentCents, getRentHistory } from "@/lib/renta-cambio";
import { RentHistorySection } from "./renta/rent-history";

export default async function LeasePage({ params }: PageProps<"/contratos/[id]">) {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <p className="text-sm">{error.message}</p>;
    throw error;
  }

  const { id } = await params;
  const lease = await getLeaseDetail(ctx, id);
  const history = await getRentHistory(ctx, id);
  if (!lease || !history) notFound();

  const optionalDate = (date: Date | null) => (date ? formatDate(date) : "—");

  const terms: [string, string][] = [
    ["Estado", LEASE_STATUS_LABEL[lease.status as LeaseStatus]],
    ["Alquiler mensual", money(currentRentCents(history), lease.currency)],
    ["Dia de vencimiento", String(lease.dueDay)],
    ["Inicio", formatDate(lease.startDate)],
    ["Fin", optionalDate(lease.endDate)],
    ["Firma", optionalDate(lease.signedAt)],
    ["Garantia pactada", money(lease.depositCents, lease.currency)],
    ["Mes adelantado", money(lease.advanceCents, lease.currency)],
    ["Preaviso", `${lease.noticeDays} dias`],
    ["Notas", lease.notes ?? "—"],
  ];

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          <Link
            href={`/edificios/${lease.unit.propertyId}/unidades/${lease.unit.id}`}
            className="underline"
          >
            {lease.unit.label}
          </Link>{" "}
          — {lease.tenant.fullName}
        </h1>
        <p className="text-sm text-black/60 dark:text-white/60">{lease.unit.property.name}</p>
        <Link href={`/contratos/${lease.id}/editar`} className="text-sm underline">
          Editar
        </Link>
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        {terms.map(([label, value]) => (
          <div key={label}>
            <dt className="text-black/50 dark:text-white/50">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      <RentHistorySection history={history} />

      <Section title="Cargos" empty="Sin cargos todavia." count={lease.charges.length}>
        {lease.charges.map((charge) => (
          <ChargeItem key={charge.id} charge={charge} />
        ))}
      </Section>

      <Section title="Pagos" empty="Sin pagos registrados todavia." count={lease.payments.length}>
        {lease.payments.map((payment) => (
          <Item
            key={payment.id}
            title={formatDate(payment.paidAt)}
            detail={[PAYMENT_METHOD_LABEL[payment.method as PaymentMethod], payment.reference]
              .filter(Boolean)
              .join(" · ")}
            amount={money(payment.amountCents, payment.currency)}
          />
        ))}
      </Section>

      <Section
        title={`Garantia — en custodia ${money(depositHeldCents(lease.depositMovements), lease.currency)}`}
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
      </Section>
    </div>
  );
}

function money(cents: number, currency: string): string {
  return formatMoney(cents, currency as Currency);
}

type Charge = NonNullable<Awaited<ReturnType<typeof getLeaseDetail>>>["charges"][number];

function ChargeItem({ charge }: { charge: Charge }) {
  const paidCents = chargePaidCents(charge);
  const period = formatPeriod({ year: charge.periodYear, month: charge.periodMonth });
  return (
    <Item
      title={`${CHARGE_TYPE_LABEL[charge.type as ChargeType]} — ${period}`}
      detail={`Vence ${formatDate(charge.dueDate)} · Pagado ${money(paidCents, charge.currency)}`}
      amount={money(charge.amountCents, charge.currency)}
    />
  );
}

function Section({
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
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">{title}</h2>
      {count === 0 ? (
        <p className="text-sm text-black/60 dark:text-white/60">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">{children}</ul>
      )}
    </section>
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

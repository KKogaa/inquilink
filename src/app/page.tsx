import Link from "next/link";
import { generateChargesForPeriod } from "./actions";
import { PaymentForm } from "@/components/payment-form";
import { NoAccess } from "@/components/no-access";
import { Aviso1683 } from "@/components/aviso-1683";
import { GuiaArranque } from "@/components/guia-arranque";
import { contarContratosActivos, etapaArranque, mostrarSoloGuia } from "@/lib/arranque";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import { DepositMovementForm, MoveOutForm } from "@/components/deposit-forms";
import { DepositBadge, StatusBadge } from "@/components/status-badge";
import { PAYMENT_METHOD_LABEL, type PaymentMethod, type Currency } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import {
  currentPeriod,
  formatDate,
  formatPeriod,
  parsePeriodKey,
  periodKey,
} from "@/lib/period";
import {
  getDepositRows,
  getLeaseRowsForPeriod,
  getProperties,
  getRecentPayments,
  type DepositRow,
  type LeaseRow,
} from "@/lib/queries";

export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  // requireGrupo redirige a /sign-in si no hay sesion. El unico error que atajamos
  // aqui es el de lista blanca: cualquier otro (incluida la redireccion) debe subir.
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <NoAccess />;
    throw error;
  }

  const { periodo, edificio } = await searchParams;
  const period = parsePeriodKey(String(periodo ?? "")) ?? currentPeriod();
  const key = periodKey(period);

  const properties = await getProperties(ctx);
  // Un id desconocido en la URL equivale a "todos", no a una vista vacia.
  const selectedId = properties.some((property) => property.id === edificio)
    ? String(edificio)
    : undefined;
  const scope = { propertyId: selectedId };

  const [rows, payments, deposits, contratosActivos] = await Promise.all([
    getLeaseRowsForPeriod(ctx, period, scope),
    getRecentPayments(ctx, 10, scope),
    getDepositRows(ctx, scope),
    contarContratosActivos(ctx),
  ]);
  const etapa = etapaArranque(properties.length, contratosActivos);
  if (etapa !== "COBRANDO" && mostrarSoloGuia(etapa, Boolean(selectedId), payments.length, deposits.length)) {
    return <GuiaArranque etapa={etapa} />;
  }

  const byProperty = groupByProperty(rows);
  const today = new Date().toISOString().slice(0, 10);
  const leaseGroups = byProperty.map((group) => ({
    propertyName: group.propertyName,
    leases: group.rows.map((row) => ({
      id: row.leaseId,
      label: `${row.unitLabel} — ${row.tenantName}`,
    })),
  }));
  // La devolucion se registra cuando el contrato ya termino, asi que este selector
  // no puede limitarse a los contratos activos como el de pagos.
  const depositGroups = groupByProperty(deposits).map((group) => ({
    propertyName: group.propertyName,
    leases: group.rows.map((row) => ({
      id: row.leaseId,
      label: `${row.unitLabel} — ${row.tenantName}${row.movedOutAt ? " (salio)" : ""}`,
    })),
  }));
  const pendingCount = rows.filter((row) => row.status !== "PAID").length;
  const selected = properties.find((property) => property.id === selectedId);

  return (
    <div className="flex flex-col gap-10">
      <Aviso1683 ctx={ctx} />
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Cobranza de {formatPeriod(period)}
          </h1>
          <p className="text-sm text-black/60 dark:text-white/60">
            {selected ? selected.name : `${properties.length} edificios`} ·{" "}
            {rows.length} contratos activos · {pendingCount} con saldo pendiente
          </p>
        </div>
        <form action={generateChargesForPeriod}>
          <input type="hidden" name="period" value={key} />
          {selectedId && <input type="hidden" name="propertyId" value={selectedId} />}
          <button
            type="submit"
            className="rounded-md border border-black/15 px-3 py-2 text-sm dark:border-white/20"
          >
            {selected ? `Generar cargos de ${selected.name}` : "Generar cargos del mes"}
          </button>
        </form>
      </section>

      {properties.length > 0 && (
        <nav className="flex flex-wrap gap-2">
          <PropertyTab href={{ pathname: "/", query: { periodo: key } }} active={!selectedId}>
            Todos los edificios
          </PropertyTab>
          {properties.map((property) => (
            <PropertyTab
              key={property.id}
              href={{ pathname: "/", query: { periodo: key, edificio: property.id } }}
              active={property.id === selectedId}
            >
              {property.name}
              <span className="ml-2 text-xs text-black/50 dark:text-white/50">
                {property._count.units} u · {property._count.tenants} inq
              </span>
            </PropertyTab>
          ))}
        </nav>
      )}

      <CurrencyTotals rows={rows} heading="Total general" />

      <section className="flex flex-col gap-6">
        <h2 className="text-lg font-medium">Contratos por edificio</h2>
        {etapa === "SIN_CONTRATOS" ? (
          <GuiaArranque etapa={etapa} />
        ) : rows.length === 0 ? (
          <EmptyState text="Este edificio no tiene contratos activos." />
        ) : (
          byProperty.map(({ propertyId, propertyName, rows: propertyRows }) => (
            <div key={propertyId} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium">{propertyName}</h3>
                <span className="text-xs text-black/50 dark:text-white/50">
                  {propertyRows.length} contratos ·{" "}
                  {propertyRows.filter((row) => row.status !== "PAID").length} pendientes
                </span>
              </div>
              <LeaseTable rows={propertyRows} />
              <CurrencyTotals rows={propertyRows} compact />
            </div>
          ))
        )}
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-lg font-medium">Garantias y mes adelantado</h2>
          <p className="text-sm text-black/60 dark:text-white/60">
            La garantia es plata en custodia, no ingreso: no entra en los totales de
            arriba. Se devuelve si el inquilino se va en la fecha pactada y avisando con
            el preaviso.
          </p>
        </div>
        {deposits.length === 0 ? (
          <EmptyState text="Ningun contrato tiene garantia pactada todavia." />
        ) : (
          <>
            <DepositTable rows={deposits} />
            <DepositTotals rows={deposits} />
          </>
        )}
      </section>

      <section className="grid gap-8 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Movimiento de garantia</h2>
          <DepositMovementForm groups={depositGroups} today={today} />
        </div>
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Salida del inquilino</h2>
          <p className="text-sm text-black/60 dark:text-white/60">
            Cierra el contrato con la fecha de entrega. Si el preaviso alcanza el plazo
            pactado, el tablero propone devolver la garantia.
          </p>
          <MoveOutForm groups={leaseGroups} today={today} />
        </div>
      </section>

      <section className="grid gap-8 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Registrar pago</h2>
          <PaymentForm groups={leaseGroups} periodKey={key} today={today} />
        </div>

        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Ultimos pagos</h2>
          {payments.length === 0 ? (
            <EmptyState text="Sin pagos registrados todavia." />
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {payments.map((payment) => (
                <li
                  key={payment.id}
                  className="flex items-baseline justify-between gap-4 rounded-md border border-black/10 px-3 py-2 dark:border-white/15"
                >
                  <span>
                    {payment.lease.unit.label} — {payment.lease.tenant.fullName}
                    <span className="block text-xs text-black/50 dark:text-white/50">
                      {payment.lease.unit.property.name} · {formatDate(payment.paidAt)} ·{" "}
                      {PAYMENT_METHOD_LABEL[payment.method as PaymentMethod]}
                    </span>
                  </span>
                  <span className="tabular-nums font-medium">
                    {formatMoney(payment.amountCents, payment.currency as Currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

type Placed = { propertyId: string; propertyName: string };
type PropertyGroup<T extends Placed> = { propertyId: string; propertyName: string; rows: T[] };

/** Agrupa los contratos por edificio conservando el orden que vino de la consulta. */
function groupByProperty<T extends Placed>(rows: T[]): PropertyGroup<T>[] {
  const groups = new Map<string, PropertyGroup<T>>();
  for (const row of rows) {
    const group = groups.get(row.propertyId) ?? {
      propertyId: row.propertyId,
      propertyName: row.propertyName,
      rows: [],
    };
    group.rows.push(row);
    groups.set(row.propertyId, group);
  }
  return [...groups.values()];
}

/** Totales por moneda: PEN y USD nunca se suman entre si. */
function CurrencyTotals({
  rows,
  heading,
  compact = false,
}: {
  rows: LeaseRow[];
  heading?: string;
  compact?: boolean;
}) {
  const totals = new Map<Currency, { charged: number; paid: number }>();
  for (const row of rows) {
    const entry = totals.get(row.currency) ?? { charged: 0, paid: 0 };
    entry.charged += row.chargedCents;
    entry.paid += row.paidCents;
    totals.set(row.currency, entry);
  }
  if (totals.size === 0) return null;

  if (compact) {
    return (
      <p className="text-sm text-black/60 dark:text-white/60">
        {[...totals].map(([currency, entry], index) => (
          <span key={currency}>
            {index > 0 && " · "}
            {currency}: cobrado {formatMoney(entry.paid, currency)} de{" "}
            {formatMoney(entry.charged, currency)}
            {entry.charged > entry.paid && (
              <> · falta {formatMoney(entry.charged - entry.paid, currency)}</>
            )}
          </span>
        ))}
      </p>
    );
  }

  return (
    <section className="flex flex-col gap-3">
      {heading && <h2 className="text-lg font-medium">{heading}</h2>}
      {[...totals].map(([currency, entry]) => (
        <div key={currency} className="grid gap-4 sm:grid-cols-3">
          <SummaryCard label={`Facturado (${currency})`} value={formatMoney(entry.charged, currency)} />
          <SummaryCard label={`Cobrado (${currency})`} value={formatMoney(entry.paid, currency)} />
          <SummaryCard
            label={`Por cobrar (${currency})`}
            value={formatMoney(entry.charged - entry.paid, currency)}
          />
        </div>
      ))}
    </section>
  );
}

function LeaseTable({ rows }: { rows: LeaseRow[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-black/10 dark:border-white/15">
      <table className="w-full text-left text-sm">
        <thead className="bg-black/[0.03] text-xs uppercase tracking-wide dark:bg-white/[0.06]">
          <tr>
            <Th>Unidad</Th>
            <Th>Inquilino</Th>
            <Th>Vence</Th>
            <Th className="text-right">Cargo</Th>
            <Th className="text-right">Pagado</Th>
            <Th>Estado</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.leaseId} className="border-t border-black/10 dark:border-white/15">
              <Td className="font-medium">{row.unitLabel}</Td>
              <Td>{row.tenantName}</Td>
              <Td>{formatDate(row.dueDate)}</Td>
              <Td className="text-right tabular-nums">
                {formatMoney(row.chargedCents, row.currency)}
              </Td>
              <Td className="text-right tabular-nums">
                {formatMoney(row.paidCents, row.currency)}
              </Td>
              <Td>
                <StatusBadge status={row.status} />
              </Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DepositTable({ rows }: { rows: DepositRow[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-black/10 dark:border-white/15">
      <table className="w-full text-left text-sm">
        <thead className="bg-black/[0.03] text-xs uppercase tracking-wide dark:bg-white/[0.06]">
          <tr>
            <Th>Unidad</Th>
            <Th>Inquilino</Th>
            <Th className="text-right">Garantia pactada</Th>
            <Th className="text-right">En custodia</Th>
            <Th className="text-right">Mes adelantado</Th>
            <Th>Estado</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.leaseId} className="border-t border-black/10 dark:border-white/15">
              <Td className="font-medium">
                {row.unitLabel}
                <span className="block text-xs text-black/50 dark:text-white/50">
                  {row.propertyName}
                </span>
              </Td>
              <Td>{row.tenantName}</Td>
              <Td className="text-right tabular-nums">
                {formatMoney(row.agreedCents, row.currency)}
              </Td>
              <Td className="text-right tabular-nums">
                {formatMoney(row.heldCents, row.currency)}
                {row.heldCents < row.agreedCents && !row.movedOutAt && (
                  <span className="block text-xs text-amber-600">
                    falta {formatMoney(row.agreedCents - row.heldCents, row.currency)}
                  </span>
                )}
              </Td>
              <Td className="text-right tabular-nums">
                {row.advanceCents === 0 ? (
                  <span className="text-black/40 dark:text-white/40">—</span>
                ) : (
                  <>
                    {formatMoney(row.advanceCents, row.currency)}
                    <span
                      className={`block text-xs ${
                        row.advancePaidCents >= row.advanceCents
                          ? "text-emerald-600"
                          : "text-amber-600"
                      }`}
                    >
                      {row.advancePaidCents >= row.advanceCents ? "cobrado" : "pendiente"}
                    </span>
                  </>
                )}
              </Td>
              <Td>
                <DepositBadge state={row.state} />
                {row.settlement && <Settlement row={row} />}
              </Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Propuesta de liquidacion cuando el inquilino ya entrego la unidad. */
function Settlement({ row }: { row: DepositRow }) {
  const settlement = row.settlement!;
  return (
    <div className="mt-1 text-xs text-black/60 dark:text-white/60">
      <div>
        Salio el {formatDate(row.movedOutAt!)} ·{" "}
        {settlement.onTime ? (
          <span className="text-emerald-600">en fecha</span>
        ) : (
          <span className="text-rose-600">fuera de fecha</span>
        )}
      </div>
      <div>
        Devolver {formatMoney(settlement.refundCents, row.currency)}
        {settlement.retainCents > 0 && (
          <> · retener {formatMoney(settlement.retainCents, row.currency)}</>
        )}
      </div>
      {settlement.reasons.map((reason) => (
        <div key={reason}>· {reason}</div>
      ))}
    </div>
  );
}

/** Cuanto dinero ajeno hay en custodia, por moneda. */
function DepositTotals({ rows }: { rows: DepositRow[] }) {
  const totals = new Map<Currency, { held: number; toRefund: number }>();
  for (const row of rows) {
    const entry = totals.get(row.currency) ?? { held: 0, toRefund: 0 };
    entry.held += row.heldCents;
    entry.toRefund += row.settlement?.refundCents ?? 0;
    totals.set(row.currency, entry);
  }

  return (
    <p className="text-sm text-black/60 dark:text-white/60">
      {[...totals].map(([currency, entry], index) => (
        <span key={currency}>
          {index > 0 && " · "}
          En custodia {formatMoney(entry.held, currency)}
          {entry.toRefund > 0 && <> · por devolver {formatMoney(entry.toRefund, currency)}</>}
        </span>
      ))}
    </p>
  );
}

function PropertyTab({
  href,
  active,
  children,
}: {
  href: React.ComponentProps<typeof Link>["href"];
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`rounded-full border px-3 py-1.5 text-sm ${
        active
          ? "border-transparent bg-foreground text-background"
          : "border-black/15 dark:border-white/20"
      }`}
    >
      {children}
    </Link>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-black/10 px-4 py-3 dark:border-white/15">
      <div className="text-xs uppercase tracking-wide text-black/50 dark:text-white/50">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <p className="rounded-lg border border-dashed border-black/15 px-4 py-6 text-sm text-black/60 dark:border-white/20 dark:text-white/60">
      {text}
    </p>
  );
}

function Th({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <th className={`px-4 py-2 font-medium ${className}`}>{children}</th>;
}

function Td({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <td className={`px-4 py-3 ${className}`}>{children}</td>;
}

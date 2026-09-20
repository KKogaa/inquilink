import Link from "next/link";
import { SignOutButton } from "@clerk/nextjs";
import { generateChargesForPeriod } from "./actions";
import { PaymentForm } from "@/components/payment-form";
import { requireOwner, UnauthorizedError } from "@/lib/auth";
import { StatusBadge } from "@/components/status-badge";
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
  getLeaseRowsForPeriod,
  getProperties,
  getRecentPayments,
  type LeaseRow,
} from "@/lib/queries";

export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  // requireOwner redirige a /sign-in si no hay sesion. El unico error que atajamos
  // aqui es el de lista blanca: cualquier otro (incluida la redireccion) debe subir.
  try {
    await requireOwner();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <NoAccess />;
    throw error;
  }

  const { periodo, edificio } = await searchParams;
  const period = parsePeriodKey(String(periodo ?? "")) ?? currentPeriod();
  const key = periodKey(period);

  const properties = await getProperties();
  // Un id desconocido en la URL equivale a "todos", no a una vista vacia.
  const selectedId = properties.some((property) => property.id === edificio)
    ? String(edificio)
    : undefined;
  const scope = { propertyId: selectedId };

  const [rows, payments] = await Promise.all([
    getLeaseRowsForPeriod(period, scope),
    getRecentPayments(10, scope),
  ]);

  const byProperty = groupByProperty(rows);
  const pendingCount = rows.filter((row) => row.status !== "PAID").length;
  const selected = properties.find((property) => property.id === selectedId);

  return (
    <div className="flex flex-col gap-10">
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

      {properties.length > 1 && (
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
        {rows.length === 0 ? (
          <EmptyState text="Aun no hay contratos activos. Carga datos de ejemplo con `npm run db:seed`." />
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

      <section className="grid gap-8 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Registrar pago</h2>
          <PaymentForm
            groups={byProperty.map((group) => ({
              propertyName: group.propertyName,
              leases: group.rows.map((row) => ({
                id: row.leaseId,
                label: `${row.unitLabel} — ${row.tenantName}`,
              })),
            }))}
            periodKey={key}
            today={new Date().toISOString().slice(0, 10)}
          />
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

type PropertyGroup = { propertyId: string; propertyName: string; rows: LeaseRow[] };

/** Agrupa los contratos por edificio conservando el orden que vino de la consulta. */
function groupByProperty(rows: LeaseRow[]): PropertyGroup[] {
  const groups = new Map<string, PropertyGroup>();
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

function NoAccess() {
  return (
    <div className="mx-auto max-w-md rounded-lg border border-black/10 px-5 py-6 text-center dark:border-white/15">
      <h1 className="text-lg font-medium">Esta cuenta no tiene acceso</h1>
      <p className="mt-2 text-sm text-black/60 dark:text-white/60">
        Pide que agreguen tu correo a INQUILINK_ALLOWED_EMAILS, o entra con otra cuenta.
      </p>
      <SignOutButton>
        <button className="mt-4 rounded-md border border-black/15 px-3 py-2 text-sm dark:border-white/20">
          Cerrar sesion
        </button>
      </SignOutButton>
    </div>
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

import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/no-access";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import {
  depositHeldCents,
  LEASE_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  type Currency,
  type LeaseStatus,
  type PaymentMethod,
} from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/period";
import { currentRentCents } from "@/lib/renta-cambio";
import { getUnitDetail, type UnitDetail } from "@/lib/unidades";
import { DeleteUnitForm, UnitForm } from "../unit-forms";
import { FotosUnidad } from "./fotos-unidad";
import { MantenimientoUnidad } from "./mantenimiento-unidad";

export default async function UnitPage({
  params,
}: PageProps<"/edificios/[id]/unidades/[unitId]">) {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <NoAccess />;
    throw error;
  }

  const { id, unitId } = await params;
  const detail = await getUnitDetail(ctx, id, unitId);
  if (!detail) notFound();

  const { unit, recentPayments } = detail;
  const active = unit.leases.find((lease) => lease.status === "ACTIVE");
  const past = unit.leases.filter((lease) => lease.status !== "ACTIVE");

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-1">
        <Link
          href={`/edificios/${unit.property.id}`}
          className="text-sm text-black/60 dark:text-white/60"
        >
          ← {unit.property.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{unit.label}</h1>
        <p className="text-sm text-black/60 dark:text-white/60">{describe(unit)}</p>
        {unit.notes && <p className="text-sm">{unit.notes}</p>}
      </section>

      {unit.leases.length === 0 ? (
        <Section title="Contratos">
          <p className="text-sm text-black/60 dark:text-white/60">Sin contratos todavia.</p>
          <Link href="/contratos/nuevo" className="text-sm underline">
            Iniciar un contrato
          </Link>
        </Section>
      ) : (
        <>
          <ActiveLease lease={active} />
          <Section title="Ultimos pagos">
            {recentPayments.length === 0 ? (
              <p className="text-sm text-black/60 dark:text-white/60">Sin pagos todavia.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {recentPayments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex items-baseline justify-between gap-4 rounded-md border border-black/10 px-3 py-2 dark:border-white/15"
                  >
                    <span>
                      {formatDate(payment.paidAt)}
                      <span className="block text-xs text-black/50 dark:text-white/50">
                        {[
                          payment.lease.tenant.fullName,
                          PAYMENT_METHOD_LABEL[payment.method as PaymentMethod],
                        ].join(" · ")}
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">
                      {money(payment.amountCents, payment.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Historial de contratos">
            {past.length === 0 ? (
              <p className="text-sm text-black/60 dark:text-white/60">Sin otros contratos.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {past.map((lease) => (
                  <li key={lease.id}>
                    <Link
                      href={`/contratos/${lease.id}`}
                      className="block rounded-md border border-black/10 px-3 py-2 dark:border-white/15"
                    >
                      <span className="font-medium">{lease.tenant.fullName}</span>
                      <span className="block text-xs text-black/50 dark:text-white/50">
                        {formatDate(lease.startDate)} —{" "}
                        {lease.endDate ? formatDate(lease.endDate) : "sin fecha de fin"} ·{" "}
                        {endReason(lease)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}

      <Section title="Editar unidad">
        <UnitForm
          propertyId={unit.propertyId}
          unit={{
            id: unit.id,
            label: unit.label,
            floor: unit.floor?.toString() ?? "",
            bedrooms: unit.bedrooms?.toString() ?? "",
            area: unit.area?.toString() ?? "",
            notes: unit.notes ?? "",
          }}
        />
        <DeleteUnitForm id={unit.id} />
      </Section>

      <FotosUnidad unitId={unit.id} />
      <MantenimientoUnidad unitId={unit.id} />
    </div>
  );
}

type UnitLease = UnitDetail["unit"]["leases"][number];

function ActiveLease({ lease }: { lease: UnitLease | undefined }) {
  if (!lease) {
    return (
      <Section title="Contrato vigente">
        <p className="text-sm text-black/60 dark:text-white/60">La unidad esta libre.</p>
        <Link href="/contratos/nuevo" className="text-sm underline">
          Iniciar un contrato
        </Link>
      </Section>
    );
  }

  const terms: [string, ReactNode][] = [
    [
      "Inquilino",
      <Link key="tenant" href={`/inquilinos/${lease.tenant.id}`} className="underline">
        {lease.tenant.fullName}
      </Link>,
    ],
    ["Alquiler vigente", money(currentRentCents(lease), lease.currency)],
    ["Inicio", formatDate(lease.startDate)],
    ["Fin", lease.endDate ? formatDate(lease.endDate) : "sin fecha de fin"],
    [
      "Garantia en custodia",
      money(depositHeldCents(lease.depositMovements), lease.currency),
    ],
  ];

  return (
    <Section title="Contrato vigente">
      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        {terms.map(([label, value]) => (
          <div key={label}>
            <dt className="text-black/50 dark:text-white/50">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <Link href={`/contratos/${lease.id}`} className="text-sm underline">
        Ver contrato
      </Link>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">{title}</h2>
      {children}
    </section>
  );
}

function endReason({ status, movedOutAt }: UnitLease): string {
  if (movedOutAt) return `Desocupo el ${formatDate(movedOutAt)}`;
  return LEASE_STATUS_LABEL[status as LeaseStatus];
}

function money(cents: number, currency: string): string {
  return formatMoney(cents, currency as Currency);
}

function describe({ floor, bedrooms, area }: UnitDetail["unit"]) {
  return [
    floor !== null && `Piso ${floor}`,
    bedrooms !== null && `${bedrooms} dorm.`,
    area !== null && `${area} m²`,
  ]
    .filter(Boolean)
    .join(" · ");
}

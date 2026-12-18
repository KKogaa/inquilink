import Link from "next/link";
import { notFound } from "next/navigation";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import { getLeaseDetail } from "@/lib/contratos";
import type { Currency } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { currentRentCents } from "@/lib/renta-cambio";
import { LeaseEditForm } from "./edit-form";

export default async function EditLeasePage({ params }: PageProps<"/contratos/[id]/editar">) {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <p className="text-sm">{error.message}</p>;
    throw error;
  }

  const { id } = await params;
  const lease = await getLeaseDetail(ctx, id);
  if (!lease) notFound();

  const dateValue = (date: Date | null) => date?.toISOString().slice(0, 10) ?? "";

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Editar contrato</h1>
        <p className="text-sm text-black/60 dark:text-white/60">
          {lease.unit.label} — {lease.tenant.fullName} · {lease.unit.property.name}
        </p>
      </div>

      <p className="text-sm">
        Alquiler mensual: {formatMoney(currentRentCents(lease), lease.currency as Currency)}.{" "}
        <Link href={`/contratos/${lease.id}`} className="underline">
          Registrar cambio de renta
        </Link>
      </p>

      <LeaseEditForm
        leaseId={lease.id}
        initial={{
          endDate: dateValue(lease.endDate),
          signedAt: dateValue(lease.signedAt),
          dueDay: String(lease.dueDay),
          noticeDays: String(lease.noticeDays),
          notes: lease.notes ?? "",
        }}
      />
    </div>
  );
}

import { notFound } from "next/navigation";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import type { Currency } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { currentRentCents, getRentHistory } from "@/lib/renta-cambio";
import { RentChangeForm } from "./rent-change-form";

export default async function RentChangePage({ params }: PageProps<"/contratos/[id]/renta">) {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <p className="text-sm">{error.message}</p>;
    throw error;
  }

  const { id } = await params;
  const lease = await getRentHistory(ctx, id);
  if (!lease) notFound();

  return (
    <div className="flex max-w-md flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Cambiar alquiler</h1>
        <p className="text-sm text-black/60 dark:text-white/60">
          {lease.unit.label} — {lease.tenant.fullName}. Alquiler vigente:{" "}
          {formatMoney(currentRentCents(lease), lease.currency as Currency)}. Los meses
          anteriores no cambian.
        </p>
      </div>
      <RentChangeForm leaseId={lease.id} />
    </div>
  );
}

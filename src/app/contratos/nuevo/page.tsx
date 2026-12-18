import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import { getLeaseFormOptions } from "@/lib/contratos";
import { LeaseForm } from "./lease-form";

export default async function NewLeasePage() {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <p className="text-sm">{error.message}</p>;
    throw error;
  }

  const properties = await getLeaseFormOptions(ctx);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Nuevo contrato</h1>
        <p className="text-sm text-black/60 dark:text-white/60">
          La unidad y el inquilino deben ser del mismo edificio. La garantia y el mes
          adelantado van en la moneda del contrato.
        </p>
      </div>
      <LeaseForm properties={properties} today={today} />
    </div>
  );
}

import Link from "next/link";
import { NoAccess } from "@/components/no-access";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import { listBuildings } from "@/lib/edificios";
import { BuildingForm } from "./building-forms";

export default async function BuildingsPage() {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <NoAccess />;
    throw error;
  }
  const buildings = await listBuildings(ctx);

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Edificios</h1>
        {buildings.length === 0 ? (
          <p className="rounded-lg border border-dashed border-black/15 px-4 py-6 text-sm text-black/60 dark:border-white/20 dark:text-white/60">
            Aun no hay edificios. Crea el primero con el formulario de abajo.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {buildings.map((building) => (
              <li key={building.id}>
                <Link
                  href={`/edificios/${building.id}`}
                  className="block rounded-md border border-black/10 px-4 py-3 dark:border-white/15"
                >
                  <span className="font-medium">{building.name}</span>
                  <span className="block text-sm text-black/60 dark:text-white/60">
                    {[building.address, building.district].filter(Boolean).join(" · ")}
                  </span>
                  {building.notes && (
                    <span className="block text-xs text-black/50 dark:text-white/50">
                      {building.notes}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Nuevo edificio</h2>
        <BuildingForm />
      </section>
    </div>
  );
}

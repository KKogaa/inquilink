import { NoAccess } from "@/components/no-access";
import { requireDueno, UnauthorizedError } from "@/lib/auth";
import { listColaboradores } from "@/lib/colaboradores";
import { InvitarForm } from "./invitar-form";

export default async function ColaboradoresPage() {
  try {
    await requireDueno();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <NoAccess message={error.message} />;
    throw error;
  }
  const colaboradores = await listColaboradores();

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Colaboradores</h1>
        <p className="text-sm text-black/60 dark:text-white/60">
          Invita por correo a quien te ayude con los edificios. Reciben un correo de invitacion,
          entran con su propia cuenta y ven los datos de todos los edificios. No pueden invitar
          ni ver SUNAT ni el resumen anual.
        </p>
        <InvitarForm />
      </section>
      <section className="flex flex-col gap-3">
        {colaboradores.length === 0 ? (
          <p className="rounded-lg border border-dashed border-black/15 px-4 py-6 text-sm text-black/60 dark:border-white/20 dark:text-white/60">
            Aun no hay colaboradores.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {colaboradores.map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between rounded-md border border-black/10 px-4 py-3 text-sm dark:border-white/15"
              >
                <span className="font-medium">{c.email}</span>
                <span className="text-black/60 dark:text-white/60">
                  {c.primerAccesoAt ? "Activo" : "Pendiente"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

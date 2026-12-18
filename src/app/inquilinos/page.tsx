import Link from "next/link";
import { DOC_TYPE_LABEL, type DocType } from "@/lib/domain";
import { getProperties } from "@/lib/queries";
import { getTenantRosters } from "@/lib/tenants";
import { contextoOAcceso } from "./acceso";

export default async function TenantsPage({ searchParams }: PageProps<"/inquilinos">) {
  const acceso = await contextoOAcceso();
  if ("denegado" in acceso) return acceso.denegado;
  const { ctx } = acceso;

  const { edificio } = await searchParams;
  const properties = await getProperties(ctx);
  const selectedId = properties.find((property) => property.id === edificio)?.id;
  const rosters = await getTenantRosters(ctx, { propertyId: selectedId });
  const newHref = selectedId ? `/inquilinos/nuevo?edificio=${selectedId}` : "/inquilinos/nuevo";

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Inquilinos</h1>
        <Link
          href={newHref}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background"
        >
          Nuevo inquilino
        </Link>
      </section>

      <nav className="flex flex-wrap gap-3 text-sm">
        <Link href="/inquilinos" className={selectedId ? "" : "font-semibold underline"}>
          Todos
        </Link>
        {properties.map((property) => (
          <Link
            key={property.id}
            href={`/inquilinos?edificio=${property.id}`}
            className={property.id === selectedId ? "font-semibold underline" : ""}
          >
            {property.name}
          </Link>
        ))}
      </nav>

      {rosters.length === 0 && <p className="text-sm">Todavia no hay edificios registrados.</p>}

      {rosters.map((roster) => (
        <section key={roster.id} className="flex flex-col gap-3">
          <h2 className="font-semibold">{roster.name}</h2>
          {roster.tenants.length === 0 ? (
            <p className="text-sm text-black/60 dark:text-white/60">Sin inquilinos.</p>
          ) : (
            <ul className="divide-y divide-black/10 text-sm dark:divide-white/15">
              {roster.tenants.map((tenant) => (
                <li key={tenant.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                  <Link href={`/inquilinos/${tenant.id}`} className="font-medium underline">
                    {tenant.fullName}
                  </Link>
                  <span>
                    {DOC_TYPE_LABEL[tenant.docType as DocType]} {tenant.docNumber}
                  </span>
                  <span className="text-black/60 dark:text-white/60">
                    {[tenant.phone, tenant.email].filter(Boolean).join(" · ")}
                  </span>
                  <Link href={`/inquilinos/${tenant.id}/editar`} className="ml-auto underline">
                    Editar
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

import { notFound } from "next/navigation";
import { getTenant } from "@/lib/tenants";
import { contextoOAcceso } from "../../acceso";
import { DeleteTenantForm, TenantForm } from "../../tenant-form";

export default async function EditTenantPage({ params }: PageProps<"/inquilinos/[id]/editar">) {
  const acceso = await contextoOAcceso();
  if ("denegado" in acceso) return acceso.denegado;
  const { ctx } = acceso;

  const { id } = await params;
  const tenant = await getTenant(ctx, id);
  if (!tenant) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Editar inquilino</h1>
        <p className="text-sm text-black/60 dark:text-white/60">{tenant.property.name}</p>
      </div>
      <TenantForm
        tenantId={tenant.id}
        properties={[]}
        initial={{
          propertyId: tenant.propertyId,
          fullName: tenant.fullName,
          docType: tenant.docType,
          docNumber: tenant.docNumber ?? "",
          phone: tenant.phone ?? "",
          email: tenant.email ?? "",
          notes: tenant.notes ?? "",
        }}
      />
      {tenant._count.leases > 0 ? (
        <p className="text-sm text-black/60 dark:text-white/60">
          Tiene contratos registrados, por eso no se puede eliminar.
        </p>
      ) : (
        <DeleteTenantForm tenantId={tenant.id} propertyId={tenant.propertyId} />
      )}
    </div>
  );
}

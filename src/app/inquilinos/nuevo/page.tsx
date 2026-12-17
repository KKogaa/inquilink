import { getProperties } from "@/lib/queries";
import { accessDenied } from "../acceso";
import { TenantForm } from "../tenant-form";

export default async function NewTenantPage({ searchParams }: PageProps<"/inquilinos/nuevo">) {
  const denied = await accessDenied();
  if (denied) return denied;

  const { edificio } = await searchParams;
  const properties = await getProperties();
  const propertyId = properties.find((property) => property.id === edificio)?.id ?? "";

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Nuevo inquilino</h1>
      <TenantForm
        properties={properties.map(({ id, name }) => ({ id, name }))}
        initial={{
          propertyId,
          fullName: "",
          docType: "DNI",
          docNumber: "",
          phone: "",
          email: "",
          notes: "",
        }}
      />
    </div>
  );
}

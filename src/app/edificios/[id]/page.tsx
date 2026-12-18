import Link from "next/link";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/no-access";
import { requireOwner, UnauthorizedError } from "@/lib/auth";
import { getBuilding } from "@/lib/edificios";
import { BuildingForm, DeleteBuildingForm } from "../building-forms";
import { UnitSection } from "./unidades/unit-section";

export default async function BuildingPage({ params }: PageProps<"/edificios/[id]">) {
  try {
    await requireOwner();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <NoAccess message={error.message} />;
    throw error;
  }
  const { id } = await params;
  const building = await getBuilding(id);
  if (!building) notFound();

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-1">
        <Link href="/edificios" className="text-sm text-black/60 dark:text-white/60">
          ← Edificios
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{building.name}</h1>
        <p className="text-sm text-black/60 dark:text-white/60">
          {[building.address, building.district].filter(Boolean).join(" · ")}
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Datos del edificio</h2>
        <BuildingForm
          building={{
            id: building.id,
            name: building.name,
            address: building.address,
            district: building.district ?? "",
            notes: building.notes ?? "",
          }}
        />
      </section>

      <UnitSection propertyId={building.id} />

      <DeleteBuildingForm id={building.id} />
    </div>
  );
}

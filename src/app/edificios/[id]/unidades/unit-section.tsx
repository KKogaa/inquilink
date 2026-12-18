import Link from "next/link";
import { listUnits } from "@/lib/unidades";
import { DeleteUnitForm, UnitForm } from "./unit-forms";

export async function UnitSection({ propertyId }: { propertyId: string }) {
  const units = await listUnits(propertyId);

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Unidades</h2>

      {units.length === 0 ? (
        <p className="text-sm text-black/60 dark:text-white/60">Este edificio no tiene unidades.</p>
      ) : (
        <ul className="divide-y divide-black/10 dark:divide-white/10">
          {units.map((unit) => (
            <li key={unit.id} className="py-3">
              <details>
                <summary className="cursor-pointer text-sm">
                  <span className="font-medium">{unit.label}</span>
                  <span className="text-black/60 dark:text-white/60">{describe(unit)}</span>
                </summary>
                <Link
                  href={`/edificios/${propertyId}/unidades/${unit.id}`}
                  className="mt-2 inline-block text-sm underline"
                >
                  Ver unidad
                </Link>
                <div className="mt-3 flex flex-col gap-3">
                  <UnitForm
                    propertyId={propertyId}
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
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}

      <h3 className="text-sm font-medium">Nueva unidad</h3>
      <UnitForm propertyId={propertyId} />
    </section>
  );
}

function describe({ floor, bedrooms, area }: Awaited<ReturnType<typeof listUnits>>[number]) {
  return [
    floor !== null && ` · Piso ${floor}`,
    bedrooms !== null && ` · ${bedrooms} dorm.`,
    area !== null && ` · ${area} m²`,
  ]
    .filter(Boolean)
    .join("");
}

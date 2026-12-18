<<<<<<< HEAD
import Link from "next/link";
import type { ContextoGrupo } from "@/lib/grupo";
import { formatMoneyCorto } from "@/lib/money";
import { listUnitsWithOccupancy, type OcupacionUnidad } from "@/lib/unidades";
import { DeleteUnitForm, UnitForm } from "./unit-forms";
=======
import { listUnits } from "@/lib/unidades";
import { BulkUnitsForm, DeleteUnitForm, UnitForm } from "./unit-forms";
>>>>>>> 4ef680a (feat(unidades): alta masiva de unidades por piso)

export async function UnitSection({
  ctx,
  propertyId,
}: {
  ctx: ContextoGrupo;
  propertyId: string;
}) {
  const units = await listUnitsWithOccupancy(ctx, { propertyId });
  const ocupadas = units.filter((unit) => unit.ocupacion.estado === "OCUPADA").length;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Unidades</h2>
      {units.length > 0 && (
        <p className="text-sm text-black/60 dark:text-white/60">
          {ocupadas} de {units.length} ocupadas
        </p>
      )}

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
                  <span className="block text-black/60 dark:text-white/60">{ocupacionTexto(unit.ocupacion)}</span>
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

      <h3 className="text-sm font-medium">Agregar varias</h3>
      <BulkUnitsForm propertyId={propertyId} />
    </section>
  );
}

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];

function ocupacionTexto(ocupacion: OcupacionUnidad) {
  if (ocupacion.estado === "OCUPADA") {
    const renta = formatMoneyCorto(ocupacion.rentCents, ocupacion.currency);
    return `Ocupada · ${ocupacion.tenantName} · ${renta} · vence el dia ${ocupacion.dueDay}`;
  }
  if (!ocupacion.desde || ocupacion.ultimaRentaCents === null || !ocupacion.currency) return "Vacante";
  const { year, month } = ocupacion.desde;
  const ultima = formatMoneyCorto(ocupacion.ultimaRentaCents, ocupacion.currency);
  return `Vacante desde ${MESES_CORTOS[month - 1]} ${year} · Ultimo alquiler: ${ultima}`;
}

function describe({ floor, bedrooms, area }: { floor: number | null; bedrooms: number | null; area: number | null }) {
  return [
    floor !== null && ` · Piso ${floor}`,
    bedrooms !== null && ` · ${bedrooms} dorm.`,
    area !== null && ` · ${area} m²`,
  ]
    .filter(Boolean)
    .join("");
}

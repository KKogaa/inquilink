import Link from "next/link";
import { requireGrupo, UnauthorizedError } from "@/lib/auth";
import type { ContextoGrupo } from "@/lib/grupo";
import { formatPeriod, parsePeriodKey, periodKey } from "@/lib/period";
import { getProperties } from "@/lib/queries";
import { periodoAPagar } from "@/lib/sunat-pago";
import { Datos1683 } from "./datos-1683";
import { PagoSeccion, TarjetaMensual } from "./pago-seccion";

export default async function SunatPage({ searchParams }: PageProps<"/sunat">) {
  let ctx: ContextoGrupo;
  try {
    ctx = await requireGrupo();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <p>{error.message}</p>;
    throw error;
  }

  const { periodo, edificio } = await searchParams;
  const period = parsePeriodKey(String(periodo ?? "")) ?? periodoAPagar(new Date());
  const key = periodKey(period);

  const properties = await getProperties(ctx);
  const selectedId = properties.find((property) => property.id === edificio)?.id;

  const filtros = [{ id: undefined, name: "Todos los edificios" }, ...properties];

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Formulario 1683 de {formatPeriod(period)}
          </h1>
          <p className="text-sm text-black/60 dark:text-white/60">
            Alquiler cobrado en el mes, segun la fecha de pago. La garantia no se incluye.
          </p>
        </div>
        <form className="flex items-end gap-2 text-sm">
          {selectedId && <input type="hidden" name="edificio" value={selectedId} />}
          <label className="grid gap-1">
            Mes
            <input
              type="month"
              name="periodo"
              required
              defaultValue={key}
              className="rounded-md border border-black/15 bg-transparent px-3 py-2 dark:border-white/20"
            />
          </label>
          <button
            type="submit"
            className="rounded-md border border-black/15 px-3 py-2 dark:border-white/20"
          >
            Ver
          </button>
        </form>
      </section>

      <TarjetaMensual ctx={ctx} period={period} />

      <Datos1683 ctx={ctx} period={period} propertyId={selectedId} />

      <details className="flex flex-col gap-8">
        <summary className="cursor-pointer text-sm font-medium">Ver detalle</summary>
        <div className="flex flex-col gap-8 pt-4">
      {properties.length > 1 && (
        <nav className="flex flex-wrap gap-2">
          {filtros.map((filtro) => (
            <Link
              key={filtro.id ?? "todos"}
              href={{
                pathname: "/sunat",
                query: filtro.id ? { periodo: key, edificio: filtro.id } : { periodo: key },
              }}
              className={`rounded-full border px-3 py-1.5 text-sm ${
                filtro.id === selectedId
                  ? "border-transparent bg-foreground text-background"
                  : "border-black/15 dark:border-white/20"
              }`}
            >
              {filtro.name}
            </Link>
          ))}
        </nav>
      )}

      <PagoSeccion ctx={ctx} period={period} />
        </div>
      </details>
    </div>
  );
}

import { requireOwner, UnauthorizedError } from "@/lib/auth";

export default async function ResumenPage() {
  try {
    await requireOwner();
  } catch (error) {
    if (error instanceof UnauthorizedError) return <p>Esta cuenta no tiene acceso a Inquilink.</p>;
    throw error;
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Resumen anual</h1>
      <p className="text-sm text-black/60 dark:text-white/60">
        Todos los pagos recibidos en el año, sin las garantias. Los montos van en soles o dolares
        segun la columna Moneda, con punto decimal y sin separador de miles.
      </p>
      <form action="/resumen/csv" className="flex items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Año
          <input
            type="number"
            name="anio"
            min={2000}
            max={2100}
            required
            defaultValue={new Date().getFullYear()}
            className="w-28 rounded-md border border-black/15 bg-transparent px-3 py-1.5 dark:border-white/20"
          />
        </label>
        <button className="rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background">
          Descargar CSV
        </button>
      </form>
    </div>
  );
}

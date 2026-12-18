export function MantenimientoUnidad({ unitId }: { unitId: string }) {
  return (
    <section className="flex flex-col gap-3" data-unit-id={unitId}>
      <h2 className="text-lg font-medium">Mantenimiento</h2>
      <p className="text-sm text-black/60 dark:text-white/60">Proximamente</p>
    </section>
  );
}

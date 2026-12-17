import Link from "next/link";
import type { Currency } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { formatPeriod } from "@/lib/period";
import type { RentHistory } from "@/lib/renta-cambio";

export function RentHistorySection({ history }: { history: RentHistory }) {
  const start = {
    year: history.startDate.getUTCFullYear(),
    month: history.startDate.getUTCMonth() + 1,
  };
  const entries = [
    { key: "inicial", label: `${formatPeriod(start)} (inicial)`, rentCents: history.rentCents },
    ...history.rentChanges.map((change) => ({
      key: change.id,
      label: formatPeriod({ year: change.effectiveYear, month: change.effectiveMonth }),
      rentCents: change.rentCents,
    })),
  ];

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-medium">Historial de alquiler</h2>
        {history.status === "ACTIVE" && (
          <Link href={`/contratos/${history.id}/renta`} className="text-sm underline">
            Cambiar alquiler
          </Link>
        )}
      </div>
      <ul className="flex flex-col gap-2 text-sm">
        {entries.map((entry) => (
          <li
            key={entry.key}
            className="flex items-baseline justify-between gap-4 rounded-md border border-black/10 px-3 py-2 dark:border-white/15"
          >
            <span>Desde {entry.label}</span>
            <span className="font-medium tabular-nums">
              {formatMoney(entry.rentCents, history.currency as Currency)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

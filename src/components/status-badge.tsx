import { CHARGE_STATUS_LABEL, type ChargeStatus } from "@/lib/domain";

const STYLES: Record<ChargeStatus, string> = {
  PAID: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  PARTIAL: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  PENDING: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  OVERDUE: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};

export function StatusBadge({ status }: { status: ChargeStatus }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${STYLES[status]}`}>
      {CHARGE_STATUS_LABEL[status]}
    </span>
  );
}

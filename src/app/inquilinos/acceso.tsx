import { requireOwner, UnauthorizedError } from "@/lib/auth";

export async function accessDenied() {
  try {
    await requireOwner();
    return null;
  } catch (error) {
    if (!(error instanceof UnauthorizedError)) throw error;
    return (
      <p className="rounded-lg border border-black/10 p-6 text-sm dark:border-white/15">
        {error.message}
      </p>
    );
  }
}

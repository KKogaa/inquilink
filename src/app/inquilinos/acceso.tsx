import { requireOwner, UnauthorizedError } from "@/lib/auth";

/**
 * requireOwner() para paginas: devuelve el aviso de "sin acceso" si la cuenta no esta en la
 * lista blanca, o null si puede pasar. La redireccion a /sign-in sigue subiendo.
 */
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

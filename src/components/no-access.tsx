import { SignOutButton } from "@clerk/nextjs";

export function NoAccess({ message }: { message?: string }) {
  return (
    <div className="mx-auto max-w-md rounded-lg border border-black/10 px-5 py-6 text-center dark:border-white/15">
      <h1 className="text-lg font-medium">Esta cuenta no tiene acceso</h1>
      <p className="mt-2 text-sm text-black/60 dark:text-white/60">
        {message ?? "Pide al dueno que te invite, o entra con otra cuenta."}
      </p>
      <SignOutButton>
        <button className="mt-4 rounded-md border border-black/15 px-3 py-2 text-sm dark:border-white/20">
          Cerrar sesion
        </button>
      </SignOutButton>
    </div>
  );
}

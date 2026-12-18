"use client";

import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";

export function NavMenu({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [rutaAbierta, setRutaAbierta] = useState(pathname);

  if (rutaAbierta !== pathname) {
    setRutaAbierta(pathname);
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="menu-principal"
        onClick={() => setOpen((v) => !v)}
        className="ml-auto rounded-md border border-black/15 px-3 py-1.5 text-sm lg:hidden dark:border-white/20"
      >
        {open ? "Cerrar menu" : "Menu"}
      </button>
      <div
        id="menu-principal"
        className={`${open ? "flex" : "hidden"} w-full flex-col gap-4 border-t border-black/10 pt-4 lg:flex lg:w-auto lg:flex-1 lg:flex-row lg:items-center lg:gap-5 lg:whitespace-nowrap lg:border-0 lg:pt-0 dark:border-white/15`}
      >
        {children}
      </div>
    </>
  );
}

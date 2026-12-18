"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/sunat", etiqueta: "Este mes" },
  { href: "/sunat/anual", etiqueta: "Resumen anual" },
  { href: "/sunat/configuracion", etiqueta: "Configuracion" },
] as const;

export function SunatTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="SUNAT" className="mb-8 flex gap-6 border-b border-black/10 text-sm dark:border-white/15">
      {TABS.map(({ href, etiqueta }) => {
        const activa = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={activa ? "page" : undefined}
            className={`-mb-px border-b-2 pb-2 ${activa ? "border-foreground font-medium" : "border-transparent text-black/60 dark:text-white/60"}`}
          >
            {etiqueta}
          </Link>
        );
      })}
    </nav>
  );
}

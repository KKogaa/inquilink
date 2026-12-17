import Link from "next/link";
import type { EtapaArranque } from "@/lib/arranque";

const PASOS = {
  SIN_EDIFICIOS: {
    titulo: "Aun no tienes edificios",
    texto: (
      <>
        Empieza por crear tu primer edificio. Luego abrelo en{" "}
        <Link href="/edificios" className="underline">
          Edificios para agregar sus unidades
        </Link>
        ; de el cuelgan tambien los inquilinos y los contratos.
      </>
    ),
    href: "/edificios",
    accion: "Crear el primer edificio",
  },
  SIN_CONTRATOS: {
    titulo: "Aun no hay contratos activos",
    texto: "Inicia un contrato para que aparezca aqui la cobranza del mes.",
    href: "/contratos/nuevo",
    accion: "Iniciar un contrato",
  },
} as const;

export function GuiaArranque({ etapa }: { etapa: Exclude<EtapaArranque, "COBRANDO"> }) {
  const paso = PASOS[etapa];
  return (
    <section className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-black/15 px-4 py-6 dark:border-white/20">
      <h2 className="text-lg font-medium">{paso.titulo}</h2>
      <p className="text-sm text-black/60 dark:text-white/60">{paso.texto}</p>
      <Link href={paso.href} className="rounded-md bg-foreground px-3 py-2 text-sm font-medium text-background">
        {paso.accion}
      </Link>
    </section>
  );
}

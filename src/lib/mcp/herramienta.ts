import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ContextoGrupo } from "../grupo";

export type AnotacionesHerramienta = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
};

export type Herramienta = {
  nombre: string;
  titulo: string;
  descripcion: string;
  entrada: z.ZodObject;
  anotaciones: AnotacionesHerramienta;
  ejecutar(args: unknown, ctx: ContextoGrupo): Promise<unknown>;
};

export type ResultadoMcp<T> = { ok: true; valor: T } | { ok: false; error: string };

/** Error de dominio que el registro convierte en `isError` con este mensaje. */
export class ErrorHerramienta extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErrorHerramienta";
  }
}

export function definirLectura<E extends z.ZodObject>(def: {
  nombre: string;
  titulo: string;
  descripcion: string;
  entrada: E;
  ejecutar(args: z.infer<E>, ctx: ContextoGrupo): Promise<unknown>;
}): Herramienta {
  return {
    nombre: def.nombre,
    titulo: def.titulo,
    descripcion: def.descripcion,
    entrada: def.entrada,
    anotaciones: { readOnlyHint: true },
    ejecutar: (args, ctx) => def.ejecutar(args as z.infer<E>, ctx),
  };
}

const AVISO_VISTA_PREVIA = "Nada se guardo. Repite con confirmar: true para guardar.";

/**
 * Herramienta que escribe. Sin `confirmar: true` solo devuelve la vista previa; con el,
 * llama a `aplicar` (la misma funcion de dominio que usa la Server Action) y revalida.
 */
export function definirEscritura<E extends z.ZodObject, V>(def: {
  nombre: string;
  titulo: string;
  descripcion: string;
  entrada: E;
  destructiva: boolean;
  idempotente: boolean;
  preparar(args: z.infer<E>, ctx: ContextoGrupo): Promise<ResultadoMcp<V>>;
  aplicar(vista: V, ctx: ContextoGrupo): Promise<ResultadoMcp<unknown>>;
}): Herramienta {
  const entrada = def.entrada.extend({
    confirmar: z
      .boolean()
      .default(false)
      .describe("false (por defecto) solo muestra la vista previa; true guarda"),
  });

  return {
    nombre: def.nombre,
    titulo: def.titulo,
    descripcion: def.descripcion,
    entrada,
    anotaciones: {
      readOnlyHint: false,
      destructiveHint: def.destructiva,
      idempotentHint: def.idempotente,
    },
    async ejecutar(args, ctx) {
      const { confirmar, ...resto } = args as z.infer<E> & { confirmar: boolean };
      const preparado = await def.preparar(resto as z.infer<E>, ctx);
      if (!preparado.ok) throw new ErrorHerramienta(preparado.error);

      if (!confirmar) {
        return { vistaPrevia: preparado.valor, aviso: AVISO_VISTA_PREVIA };
      }

      const aplicado = await def.aplicar(preparado.valor, ctx);
      if (!aplicado.ok) throw new ErrorHerramienta(aplicado.error);

      revalidatePath("/", "layout");
      return aplicado.valor;
    },
  };
}

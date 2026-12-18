import type { McpServer } from "@modelcontextprotocol/server";
import { ZodError } from "zod";
import { UnauthorizedError } from "../auth";
import { CrossPropertyLeaseError, LeaseOverlapError } from "../domain";
import { MAX_CARACTERES_SALIDA } from "./config";
import { requireGrupoMcp } from "./auth";
import { ErrorHerramienta, type Herramienta } from "./herramienta";
import { HERRAMIENTAS } from "./herramientas";

export type RespuestaHerramienta = {
  content: { type: "text"; text: string }[];
  isError?: true;
};

function error(mensaje: string): RespuestaHerramienta {
  return { isError: true, content: [{ type: "text", text: mensaje }] };
}

/** JSON compacto; si pasa del tope, devuelve un recorte marcado como truncado. */
export function aTexto(resultado: unknown): string {
  const texto = JSON.stringify(resultado ?? null);
  if (texto.length <= MAX_CARACTERES_SALIDA) return texto;

  const armar = (largo: number) =>
    JSON.stringify({
      truncado: true,
      sugerencia: "usa limite/desplazamiento",
      parcial: texto.slice(0, largo),
    });
  let largo = MAX_CARACTERES_SALIDA - 200;
  for (let intento = 0; intento < 60; intento++) {
    const salida = armar(largo);
    if (salida.length <= MAX_CARACTERES_SALIDA) return salida;
    largo = Math.floor(largo * 0.9);
  }
  return armar(0);
}

function mensajeZod(e: ZodError): string {
  return e.issues.map((issue) => issue.message).join("; ");
}

/**
 * Unico limite de errores y unica puerta de acceso: ninguna herramienta corre sin
 * `requireGrupoMcp`. Lo desconocido se relanza.
 */
export async function ejecutarHerramienta(
  def: Herramienta,
  args: unknown,
  authInfo: unknown,
): Promise<RespuestaHerramienta> {
  try {
    const ctx = await requireGrupoMcp(authInfo);

    const entrada = def.entrada.safeParse(args ?? {});
    if (!entrada.success) return error(mensajeZod(entrada.error));

    const resultado = await def.ejecutar(entrada.data, ctx);
    return { content: [{ type: "text", text: aTexto(resultado) }] };
  } catch (e) {
    if (e instanceof UnauthorizedError) return error(e.message);
    if (e instanceof ZodError) return error(mensajeZod(e));
    if (
      e instanceof ErrorHerramienta ||
      e instanceof LeaseOverlapError ||
      e instanceof CrossPropertyLeaseError
    ) {
      return error(e.message);
    }
    throw e;
  }
}

export function registrarHerramientas(server: McpServer): void {
  for (const def of HERRAMIENTAS) {
    server.registerTool(
      def.nombre,
      {
        title: def.titulo,
        description: def.descripcion,
        inputSchema: def.entrada,
        annotations: def.anotaciones,
      },
      async (args, ctx) => ejecutarHerramienta(def, args, ctx.http?.authInfo),
    );
  }
}

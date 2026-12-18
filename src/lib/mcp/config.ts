import { clerkClient } from "@clerk/nextjs/server";
import type { McpAuthOptions } from "@clerk/mcp-tools/next";

export const LIMITE_PAGINA_DEFECTO = 50;
export const LIMITE_PAGINA_MAX = 200;
export const MAX_CARACTERES_SALIDA = 40_000;
/** Cargos y pagos mas recientes que incluye ver_contrato; el resto se resume en el total. */
export const MAX_CARGOS_DETALLE = 24;
export const MAX_PAGOS_DETALLE = 24;

/**
 * URL publica del recurso MCP. En Vercel sale de la variable de sistema del dominio de
 * produccion (sin variable nueva), asi que los previews anuncian la URL de produccion:
 * MCP solo se usa en produccion y en local.
 */
export function urlRecursoMcp(): string {
  const dominio = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return dominio ? `https://${dominio}/mcp` : "http://localhost:3000/mcp";
}

/**
 * `reporting: false`: Clerk no debe recibir telemetria de llamadas a herramientas,
 * los argumentos llevan datos de inquilinos y montos.
 */
export const opcionesAuthMcp: McpAuthOptions = {
  resourceUrl: urlRecursoMcp(),
  requiredScopes: ["profile"],
  discoverable: false,
  clerkClient: () => clerkClient(),
  reporting: false,
};

import { clerkInstrumentHandler } from "@clerk/mcp-tools/next";
import { createMcpHandler } from "mcp-handler";
import { opcionesAuthMcp } from "@/lib/mcp/config";
import { registrarHerramientas } from "@/lib/mcp/registro";

/**
 * Sin `clerkInstrumentServer`: agrega una herramienta `submit_feedback` que no queremos.
 * El proxy no protege por ruta; la puerta es el token (aqui) y `requireOwnerMcp` (por herramienta).
 */
const handler = createMcpHandler(registrarHerramientas);
const autenticado = clerkInstrumentHandler(handler, opcionesAuthMcp);

export { autenticado as GET, autenticado as POST, autenticado as DELETE };

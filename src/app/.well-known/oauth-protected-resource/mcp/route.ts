import { metadataCorsHandler, protectedResourceMetadataHandler } from "@clerk/mcp-tools/next";
import { opcionesAuthMcp } from "@/lib/mcp/config";

export const GET = protectedResourceMetadataHandler(opcionesAuthMcp);
export const OPTIONS = metadataCorsHandler();

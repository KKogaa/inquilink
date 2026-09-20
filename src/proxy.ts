import { clerkMiddleware } from "@clerk/nextjs/server";

/**
 * Solo adjunta el contexto de Clerk a cada request. No decide quien entra:
 * Clerk desaconseja proteger por patron de ruta (`createRouteMatcher` quedo obsoleto)
 * porque el patron puede desalinearse de como Next resuelve las rutas y dejar
 * recursos expuestos. Cada pagina y cada Server Action llama a `requireOwner()`.
 */
export default clerkMiddleware();

export const config = {
  matcher: [
    // Todas las rutas menos archivos estaticos y _next.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    // Ruta interna de Clerk (auto-proxy de la Frontend API).
    "/__clerk/:path*",
  ],
};

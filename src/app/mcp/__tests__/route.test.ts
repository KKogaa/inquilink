import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({ clerkClient: async () => ({ authenticateRequest: vi.fn() }) }));

process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ??=
  "pk_test_" + btoa("clerk.example.accounts.dev$");

const { GET, OPTIONS } = await import("../../.well-known/oauth-protected-resource/mcp/route");

const { POST } = await import("../route");

describe("POST /mcp sin token", () => {
  it.each(["tools/list", "initialize"])("%s responde 401 con el desafio de Clerk", async (method) => {
    const respuesta = await POST(
      new Request("http://localhost:3000/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} }),
      }),
    );
    expect(respuesta.status).toBe(401);
    expect(respuesta.headers.get("www-authenticate")).toContain(
      'resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/mcp"',
    );
  });
});

describe("metadatos del recurso protegido", () => {
  it("GET anuncia la URL del MCP y a Clerk como servidor de autorizacion", async () => {
    const respuesta = GET(new Request("http://localhost:3000/.well-known/oauth-protected-resource/mcp"));
    expect(respuesta.status).toBe(200);
    const json = await respuesta.json();
    expect(json.resource).toBe("http://localhost:3000/mcp");
    expect(json.authorization_servers[0]).toContain("clerk.example.accounts.dev");
  });

  it("OPTIONS responde CORS", () => {
    expect(OPTIONS().headers.get("access-control-allow-origin")).toBe("*");
  });
});

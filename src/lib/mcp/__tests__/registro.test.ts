import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const requireGrupoMcp = vi.fn();
const revalidatePath = vi.fn();
vi.mock("../auth", () => ({ requireGrupoMcp }));
vi.mock("next/cache", () => ({ revalidatePath }));

process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "inquilink-mcp-")), "test.db")}`;

const { UnauthorizedError } = await import("../../auth");
const { ejecutarHerramienta, aTexto } = await import("../registro");
const { definirEscritura } = await import("../herramienta");
const { HERRAMIENTAS } = await import("../herramientas");
const { MAX_CARACTERES_SALIDA } = await import("../config");
const { db } = await import("../../db");

const propietario = { extra: { userId: "user_1" } };
const ctxPrueba = { userId: "user_1", email: null, grupoId: "g_user_1", rol: "OWNER", legado: false };

beforeEach(() => {
  vi.clearAllMocks();
  requireGrupoMcp.mockResolvedValue(ctxPrueba);
});

describe("cuenta no permitida", () => {
  it.each(HERRAMIENTAS.map((def) => [def.nombre, def] as const))(
    "%s responde isError sin tocar la base",
    async (_nombre, def) => {
      requireGrupoMcp.mockRejectedValue(
        new UnauthorizedError("Esta cuenta no tiene acceso a Inquilink"),
      );
      const consulta = vi.spyOn(db.property, "findMany");
      const escritura = vi.spyOn(db.property, "create");

      const respuesta = await ejecutarHerramienta(def, {}, propietario);

      expect(respuesta.isError).toBe(true);
      expect(respuesta.content[0].text).toBe("Esta cuenta no tiene acceso a Inquilink");
      expect(consulta).not.toHaveBeenCalled();
      expect(escritura).not.toHaveBeenCalled();
    },
  );
});

describe("escritura con confirmar", () => {
  const aplicar = vi.fn();
  const herramienta = definirEscritura({
    nombre: "falsa",
    titulo: "Falsa",
    descripcion: "Prueba",
    entrada: z.object({ monto: z.string().regex(/^\d+$/, "Monto invalido") }),
    destructiva: false,
    idempotente: false,
    async preparar({ monto }) {
      return monto === "0" ? { ok: false, error: "Monto en cero" } : { ok: true, valor: { monto } };
    },
    aplicar,
  });

  it("sin confirmar devuelve la vista previa y no aplica", async () => {
    const respuesta = await ejecutarHerramienta(herramienta, { monto: "10" }, propietario);

    expect(JSON.parse(respuesta.content[0].text)).toMatchObject({
      vistaPrevia: { monto: "10" },
      aviso: expect.stringContaining("Nada se guardo"),
    });
    expect(aplicar).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("con confirmar aplica y revalida", async () => {
    aplicar.mockResolvedValue({ ok: true, valor: { id: "x" } });
    const respuesta = await ejecutarHerramienta(
      herramienta,
      { monto: "10", confirmar: true },
      propietario,
    );

    expect(respuesta.isError).toBeUndefined();
    expect(aplicar).toHaveBeenCalledWith({ monto: "10" }, ctxPrueba);
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("un error de dominio devuelve isError y no escribe", async () => {
    const respuesta = await ejecutarHerramienta(
      herramienta,
      { monto: "0", confirmar: true },
      propietario,
    );

    expect(respuesta).toMatchObject({ isError: true, content: [{ text: "Monto en cero" }] });
    expect(aplicar).not.toHaveBeenCalled();
  });

  it("entrada invalida devuelve el mensaje de Zod y no escribe", async () => {
    const respuesta = await ejecutarHerramienta(
      herramienta,
      { monto: "abc", confirmar: true },
      propietario,
    );

    expect(respuesta).toMatchObject({ isError: true, content: [{ text: "Monto invalido" }] });
    expect(aplicar).not.toHaveBeenCalled();
  });
});

describe("aTexto", () => {
  it("deja intacto lo que cabe", () => {
    expect(aTexto({ a: 1 })).toBe('{"a":1}');
  });

  it("recorta y marca como truncado lo que pasa del tope", () => {
    const salida = aTexto({ datos: "x".repeat(MAX_CARACTERES_SALIDA * 2) });
    expect(salida.length).toBeLessThanOrEqual(MAX_CARACTERES_SALIDA);
    expect(JSON.parse(salida)).toMatchObject({ truncado: true });
  });
});

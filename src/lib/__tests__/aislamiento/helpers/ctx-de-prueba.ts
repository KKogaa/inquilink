import type { ContextoGrupo } from "@/lib/grupo";
import type { db as Db } from "@/lib/db";

/** Un grupo con su contexto, para las pruebas que no comparan grupos. */
export async function crearCtxDePrueba(db: typeof Db, userId = "user_prueba"): Promise<ContextoGrupo> {
  const grupo = await db.grupo.create({ data: { nombre: "Grupo de prueba" } });
  return { userId, email: null, grupoId: grupo.id, rol: "OWNER", legado: false };
}

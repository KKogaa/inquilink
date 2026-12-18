import { clerkClient } from "@clerk/nextjs/server";
import { z } from "zod";
import { correosDueno } from "@/lib/auth";
import { db } from "@/lib/db";

export const invitacionSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Escribe un correo")
    .pipe(z.email("El correo no es valido")),
});

export type InvitacionState = { ok: boolean; error?: string; email?: string };

export function listColaboradores() {
  return db.colaborador.findMany({ orderBy: { invitedAt: "desc" } });
}

/**
 * Registra al colaborador y pide a Clerk que envie la invitacion. Clerk va primero: si
 * falla no queda registro. `ignoreExisting` evita el error cuando el correo ya tiene
 * cuenta en Clerk; esa persona entra con su sesion de siempre.
 */
export async function invitarColaborador(
  entrada: { email: string },
  invitadoPor: string | null,
): Promise<InvitacionState> {
  const parsed = invitacionSchema.safeParse(entrada);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0].message, email: entrada.email };
  }
  const { email } = parsed.data;

  if (correosDueno().includes(email)) {
    return { ok: false, error: "Ese correo es del dueno, ya tiene acceso", email };
  }
  if (await db.colaborador.findUnique({ where: { email } })) {
    return { ok: false, error: "Ese correo ya fue invitado", email };
  }

  let invitacion;
  try {
    const clerk = await clerkClient();
    invitacion = await clerk.invitations.createInvitation({
      emailAddress: email,
      ignoreExisting: true,
      notify: true,
    });
  } catch {
    return { ok: false, error: "No se pudo enviar la invitacion. Intenta de nuevo", email };
  }

  await db.colaborador.create({
    data: { email, invitedBy: invitadoPor ?? "dueno", clerkInvitationId: invitacion.id },
  });
  return { ok: true };
}

import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { ClerkProvider, Show, SignInButton, SignUpButton, UserButton } from "@clerk/nextjs";
import { esES } from "@clerk/localizations";
import { NavMenu } from "@/components/nav-menu";
import { rolActual } from "@/lib/auth";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Inquilink",
  description: "Control de alquileres y pagos de inquilinos",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const esDueno = (await rolActual()) === "OWNER";
  return (
    <html
      lang="es-PE"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <ClerkProvider localization={esES}>
          <header className="border-b border-black/10 dark:border-white/15">
            <nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-4 px-6 py-4 lg:flex-nowrap">
              <Link href="/" className="font-semibold tracking-tight">
                Inquilink
              </Link>
              <span className="hidden text-sm text-black/60 xl:inline dark:text-white/60">
                Alquileres y pagos
              </span>
              <NavMenu>
              <Link href="/inquilinos" className="text-sm">Inquilinos</Link>
              <Show when="signed-in">
                <Link href="/edificios" className="text-sm">
                  Edificios
                </Link>
              </Show>
              {esDueno && <Link href="/resumen" className="text-sm">Resumen anual</Link>}
              {esDueno && <Link href="/colaboradores" className="text-sm">Colaboradores</Link>}
              <Link href="/sunat" className="text-sm">SUNAT</Link>
              <Link href="/sunat/anual" className="text-sm">SUNAT anual</Link>
              <Link href="/sunat/configuracion" className="text-sm hover:underline">Config. SUNAT</Link>
              <Link href="/contratos/nuevo" className="text-sm">Nuevo contrato</Link>
              <div className="flex flex-wrap items-center gap-3 lg:ml-auto lg:flex-nowrap">
                <Show when="signed-in">
                  <UserButton />
                </Show>
                <Show when="signed-out">
                  <SignInButton mode="modal">
                    <button className="rounded-md border border-black/15 px-3 py-1.5 text-sm dark:border-white/20">
                      Iniciar sesion
                    </button>
                  </SignInButton>
                  <SignUpButton mode="modal">
                    <button className="rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background">
                      Crear cuenta
                    </button>
                  </SignUpButton>
                </Show>
              </div>
              </NavMenu>
            </nav>
          </header>
          <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">{children}</main>
        </ClerkProvider>
      </body>
    </html>
  );
}

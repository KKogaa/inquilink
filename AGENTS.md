<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Inquilink

Control de alquileres de departamentos en Peru. Next.js 16 (App Router) + Prisma 7 + SQLite (libSQL; Turso en produccion).
Lee el README para el modelo de datos y los scripts.

## Convenciones

- **Multi-edificio.** Los inquilinos cuelgan de un edificio (`Tenant.propertyId`), no son globales.
  Toda consulta nueva del tablero acepta `PropertyScope` y toda vista agrupa o filtra por edificio.
- **Contratos dentro de un mismo edificio.** Crea contratos con `createLease()`, que valida
  unidad e inquilino con `assertSameProperty()`. No uses `db.lease.create()` directo. Si el
  contrato se firma cobrando garantia y/o mes adelantado, usa `startLease()`.
- **La garantia no es ingreso.** Vive en `DepositMovement` (recibida / devuelta / retenida),
  nunca en `Payment`, y no entra en los totales de cobranza. El saldo en custodia se calcula
  con `depositHeldCents()`; que corresponda devolverla lo decide `depositSettlement()`.
  Ojo: `Payment.method = "DEPOSIT"` es *deposito bancario*, no la garantia.
- **El mes por adelantado si es ingreso**: es el pago del alquiler del primer periodo del
  contrato, asi que se registra como `Payment` contra ese cargo.
- **Dinero en centimos.** Los campos terminan en `Cents` y son `Int`. Convierte en los bordes
  con `parseAmountToCents` / `formatMoney` (`src/lib/money.ts`). Nunca uses `Float` para montos.
- **Nunca sumes montos de distinta moneda.** Agrupa por `currency` (PEN / USD).
- **SQLite no tiene enums.** Toda opcion valida vive en `src/lib/domain.ts` con su esquema Zod
  y su etiqueta en espanol; los modelos guardan `String`.
- **El estado de cobranza se deriva de los pagos**, no se guarda en la base.
- **UI en espanol** (es-PE); el codigo, los nombres y los comentarios tambien en espanol,
  sin tildes en identificadores.
- **Mutaciones via Server Actions** en `src/app/actions.ts`, validadas con Zod y cerrando con
  `revalidatePath`. **Toda action nueva empieza con `await requireOwner()`** (`src/lib/auth.ts`):
  el proxy no basta, las actions son alcanzables por POST directo.
- **Auth con Clerk Core 3**: no existen `<SignedIn>` / `<SignedOut>` / `<Protect>`, se usa
  `<Show when="signed-in">`. El middleware vive en `src/proxy.ts` (Next 16 renombro
  `middleware.ts` a `proxy.ts`) y **no protege por ruta**: `createRouteMatcher` esta obsoleto.
- **Cada pagina nueva empieza con `await requireOwner()`**, igual que las actions. Sin eso la
  pagina queda publica. No envuelvas `requireOwner()` en un catch generico: la redireccion a
  `/sign-in` viaja como excepcion. Ataja solo `UnauthorizedError`.
- Despues de tocar `prisma/schema.prisma`: `pnpm run db:migrate` y `pnpm run db:generate`.
- Antes de dar por terminado un cambio: `pnpm run typecheck && pnpm run test && pnpm run lint`.

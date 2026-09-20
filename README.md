# Inquilink

Control de alquileres y pagos de inquilinos para departamentos en Peru.
Maneja varios edificios a la vez, y cada edificio lleva su propio padron de inquilinos.

## Stack

- **Next.js 16** (App Router, Server Components, Server Actions) + TypeScript
- **Tailwind CSS 4**
- **Prisma 7** sobre **SQLite** en desarrollo (driver adapter `better-sqlite3`)
- **Clerk** para autenticacion (Core 3, UI en espanol)
- **Zod** para validar formularios, **Vitest** para las pruebas de logica

## Puesta en marcha

```bash
npm install
cp .env.example .env
# pega tus claves de Clerk en .env (ver "Autenticacion")
npm run db:migrate    # crea dev.db en la raiz y aplica migraciones
npm run db:seed       # datos de ejemplo
npm run dev           # http://localhost:3000
```

Sin claves de Clerk validas la app no arranca: toda ruta distinta de `/sign-in` y
`/sign-up` exige sesion.

## Autenticacion

1. `clerk auth login` y luego `clerk init` escriben las claves en `.env` y enlazan el
   proyecto con la aplicacion de Clerk. Tambien puedes copiarlas a mano desde
   [dashboard.clerk.com](https://dashboard.clerk.com).
   Verifica el estado en cualquier momento con `clerk doctor`.
2. **Restringe el registro.** Cualquiera puede crear cuenta por defecto. Dos candados,
   conviene poner los dos:
   - En el panel de Clerk: *User & Authentication → Restrictions → Sign-up mode: Restricted*,
     e invita tu propio correo.
   - En `.env`: `INQUILINK_ALLOWED_EMAILS="tucorreo@ejemplo.com"`. Si la lista esta vacia,
     cualquier cuenta autenticada entra.

Como esta armado:

- `src/proxy.ts` (antes `middleware.ts`; Next 16 lo renombro) solo adjunta el contexto de
  Clerk. **No protege por ruta**: Clerk marco `createRouteMatcher` como obsoleto porque el
  patron de rutas puede desalinearse de como Next resuelve las peticiones.
- La proteccion vive en cada recurso: `requireOwner()` (`src/lib/auth.ts`) corre al inicio de
  cada pagina y cada Server Action. Hace `auth.protect()` (manda a `/sign-in` si no hay sesion)
  y despues valida la lista blanca. **Toda pagina nueva debe llamarlo**, si no queda publica.
- `requireOwner()` redirige lanzando un error especial de Next: quien lo llame no debe
  envolverlo en un `catch` generico, solo atajar `UnauthorizedError`.
- Los datos no estan asociados a un usuario: cualquier cuenta permitida ve todo. Si algun dia
  entra mas de un propietario, hay que agregar `ownerId` a `Property` y filtrar por el.

## Scripts

| Script | Descripcion |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` / `npm start` | Build y servidor de produccion |
| `npm run db:migrate` | Crear/aplicar migraciones (`prisma migrate dev`) |
| `npm run db:generate` | Regenerar Prisma Client en `src/generated/prisma` |
| `npm run db:studio` | Explorar la base en Prisma Studio |
| `npm run db:seed` | Cargar datos de ejemplo |
| `npm run test` | Pruebas unitarias (Vitest) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |

## Modelo de datos

```
Property (edificio)
  ├─ Unit (departamento)
  │    └─ Lease (contrato: unidad + inquilino + alquiler + dia de vencimiento)
  │         ├─ Charge (cargo del mes: alquiler, mantenimiento, mora, ...)
  │         │    └─ Payment (pago imputado al cargo)
  │         └─ Payment (pago sin cargo asociado, ej. adelanto)
  └─ Tenant (inquilino del edificio: DNI / CE / PASAPORTE / RUC)
```

Decisiones:

- **Cada inquilino pertenece a un edificio** (`Tenant.propertyId`). Los edificios no comparten
  padron: si la misma persona alquila en dos edificios, son dos fichas, una por edificio. Por eso
  el documento es unico por edificio (`@@unique([propertyId, docType, docNumber])`) y no global.
- **Un contrato no puede cruzar edificios.** La base no puede expresar esa regla, asi que la
  impone `createLease()` en `src/lib/queries.ts`; toda alta de contrato debe pasar por ahi.
- **Las consultas del tablero aceptan un filtro de edificio** (`PropertyScope`). Sin filtro se ve
  todo, agrupado por edificio y con subtotales por edificio y moneda.
- **El dinero se guarda en centimos** (`Int`, campos `*Cents`). Nada de floats.
- **Monedas PEN y USD** conviven; los totales nunca se suman entre monedas.
- **SQLite no tiene enums**: los campos de tipo/estado son `String` y las opciones
  validas viven en `src/lib/domain.ts` (con esquemas Zod y etiquetas en espanol).
- **El estado de cobranza se deriva**, no se guarda: `chargeStatus()` compara lo
  cobrado contra lo pagado y la fecha de vencimiento.
- **Los cargos del mes se generan con `generateRentCharges()`** y la operacion es
  idempotente, asi que se puede volver a ejecutar sin duplicar.

## Estructura

```
prisma/schema.prisma     modelo de datos y migraciones
prisma/seed.ts           datos de ejemplo
src/proxy.ts             clerkMiddleware: exige sesion en toda ruta privada
src/app/page.tsx         tablero de cobranza del mes
src/app/actions.ts       Server Actions (registrar pago, generar cargos)
src/app/sign-in          pantalla de acceso de Clerk
src/lib/auth.ts          requireOwner(): sesion + lista blanca de correos
src/lib/db.ts            Prisma Client (singleton para dev)
src/lib/domain.ts        tipos, opciones validas y estado de cobranza
src/lib/money.ts         centimos y formato es-PE
src/lib/period.ts        periodos mensuales y vencimientos
src/lib/queries.ts       consultas del tablero (con filtro de edificio), cargos y alta de contratos
```

## Pasar a Postgres

1. Cambia `provider = "postgresql"` en `prisma/schema.prisma`.
2. Instala `@prisma/adapter-pg pg` y usa `PrismaPg` en `src/lib/db.ts`.
3. Apunta `DATABASE_URL` a la base y corre `npm run db:migrate`.

## Pendiente

- ABM de edificios, unidades, inquilinos y contratos desde la web (hoy solo entran por el seed).
- Recibos en PDF y recordatorios de vencimiento.
- Historial por inquilino y reporte anual.

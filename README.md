# Inquilink

Control de alquileres y pagos de inquilinos para departamentos en Peru.
Maneja varios edificios a la vez, y cada edificio lleva su propio padron de inquilinos.

## Stack

- **Next.js 16** (App Router, Server Components, Server Actions) + TypeScript
- **Tailwind CSS 4**
- **Prisma 7** sobre **SQLite** via driver adapter `libsql`: archivo local en desarrollo, **Turso** en produccion
- **Clerk** para autenticacion (Core 3, UI en espanol)
- **Zod** para validar formularios, **Vitest** para las pruebas de logica

## Puesta en marcha

```bash
pnpm install
cp .env.example .env
# pega tus claves de Clerk en .env (ver "Autenticacion")
pnpm run db:migrate    # crea dev.db en la raiz y aplica migraciones
pnpm run db:seed       # datos de ejemplo
pnpm run dev           # http://localhost:3000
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
- La proteccion vive en cada recurso: `requireGrupo()` (`src/lib/auth.ts`) corre al inicio de
  cada pagina y cada Server Action. Hace `auth.protect()` (manda a `/sign-in` si no hay sesion)
  y despues valida la lista blanca. **Toda pagina nueva debe llamarlo**, si no queda publica.
- `requireGrupo()` redirige lanzando un error especial de Next: quien lo llame no debe
  envolverlo en un `catch` generico, solo atajar `UnauthorizedError`.
- Los datos pertenecen a un **grupo**: `requireGrupo()` devuelve el `ContextoGrupo` de la cuenta
  (`userId`, `grupoId`, `rol`) y crea su grupo personal (`g_<userId>`) en el primer ingreso. Cada
  consulta de `src/lib/` lo recibe como primer parametro y filtra por `Property.grupoId`; una cuenta
  nunca ve ni modifica edificios de otro grupo. Los edificios anteriores a los grupos
  (`grupoId` nulo) solo los ve la lista blanca `INQUILINK_ALLOWED_EMAILS`.
- `pnpm run db:seed` exige `SEED_USER_ID` (id de usuario de Clerk) y carga el grupo personal de esa cuenta.

## Servidor MCP (Claude)

Inquilink expone un servidor MCP remoto en `https://<tu-dominio>/mcp` (HTTP, OAuth 2.1 con Clerk).
Solo funciona en produccion y en local: los previews anuncian la URL de produccion
(`VERCEL_PROJECT_PRODUCTION_URL`). Hoy ofrece `listar_edificios`; el resto de herramientas llega en
las siguientes historias del epico #70.

Como esta armado:

- `src/app/mcp/route.ts`: `mcp-handler` envuelto con `clerkInstrumentHandler` (`@clerk/mcp-tools`).
  Sin token valido responde 401 con `WWW-Authenticate` apuntando a
  `/.well-known/oauth-protected-resource/mcp`; `tools/list` tampoco es publico (`discoverable: false`).
- Cada herramienta pasa por `ejecutarHerramienta` (`src/lib/mcp/registro.ts`), que llama a
  `requireGrupoMcp()`: lee el usuario del token, carga su correo en Clerk y aplica la misma lista
  `INQUILINK_ALLOWED_EMAILS` que `requireGrupo()`. Una cuenta fuera de la lista recibe error y no toca la base.
- Una herramienta nueva se agrega a `HERRAMIENTAS` (`src/lib/mcp/herramientas/index.ts`) con
  `definirLectura` o `definirEscritura`; no se registra sola ni se salta la puerta.

### Puesta en marcha (una vez por instancia de Clerk)

Hazlo en la instancia **Development** (para local, URL `http://localhost:3000/mcp`) y en la
**Production** (URL `https://<dominio-de-produccion>/mcp`, el mismo host que Vercel da en
`VERCEL_PROJECT_PRODUCTION_URL`).

1. Clerk dashboard → *Agents → MCP servers → Add MCP server* con la URL exacta del `/mcp`.
   Alternativa con Clerk CLI >= 4.5: `clerk agents mcp configure <url> [--instance prod]` y luego
   `clerk agents mcp check <url>`.
2. Activa *Allow public clients* (CIMD: Claude Code y claude.ai se registran solos).
3. *OAuth applications → Settings*:
   - *Include Audience*: activado (el servidor rechaza tokens de otra audiencia).
   - *Refresh token grace period*: 30 s.
   - *Publish DCR support*: desactivado; actívalo solo si claude.ai no logra conectarse sin el.
   - *Consent screen*: activado.
   - Scopes por defecto con `profile` y `email`.
   - Formato del access token: *opaque* (la revocacion es inmediata).
4. Deja *Sign-up mode* en *Restricted* (ver "Autenticacion").
5. Vercel: no hay variables nuevas. Confirma que *Automatically expose System Environment Variables*
   este activado y que `INQUILINK_ALLOWED_EMAILS` este definida en Production. Si esta vacia,
   cualquier cuenta que pueda iniciar sesion en Clerk tendria acceso completo por MCP.
6. Si cambias el dominio de produccion en Vercel, `VERCEL_PROJECT_PRODUCTION_URL` cambia y hay que
   repetir el paso 1 con la URL nueva (y volver a conectar los clientes).
7. Hasta completar el paso 1 en produccion, `/mcp` responde 401 a todos: desplegar es seguro.

### Conectar

- claude.ai: *Settings → Connectors → Add custom connector* → `https://<dominio-de-produccion>/mcp`.
- Claude Code: `claude mcp add --transport http inquilink https://<dominio-de-produccion>/mcp` y
  luego `/mcp` para iniciar sesion con Clerk. En local: `claude mcp add --transport http inquilink-local http://localhost:3000/mcp`.

Prueba rapida sin token (debe dar 401 con `WWW-Authenticate`):

```bash
curl -si -X POST localhost:3000/mcp -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## CSV anual de pagos

En `/resumen`, "Descargar CSV" baja los pagos recibidos en el año elegido (`/resumen/csv?anio=2026`):
una fila por pago, en UTF-8 con BOM y separado por comas. Los montos van en soles o dolares segun
la columna Moneda, con punto decimal y sin separador de miles (`1250.50`). Las garantias no se
incluyen.

## Scripts

| Script | Descripcion |
| --- | --- |
| `pnpm run dev` | Servidor de desarrollo |
| `pnpm run build` / `pnpm start` | Build y servidor de produccion |
| `pnpm run db:migrate` | Crear/aplicar migraciones (`prisma migrate dev`) |
| `pnpm run db:generate` | Regenerar Prisma Client en `src/generated/prisma` |
| `pnpm run db:studio` | Explorar la base en Prisma Studio |
| `pnpm run db:seed` | Cargar datos de ejemplo |
| `pnpm run test` | Pruebas unitarias (Vitest) |
| `pnpm run typecheck` | `tsc --noEmit` |
| `pnpm run lint` | ESLint |

## Modelo de datos

```
Grupo (+ Membresia: cuenta y rol; Usuario: grupo activo de la cuenta)
Property (edificio, cuelga de un Grupo)
  ├─ Unit (departamento)
  │    └─ Lease (contrato: unidad + inquilino + alquiler + dia de vencimiento)
  │         ├─ Charge (cargo del mes: alquiler, mantenimiento, mora, ...)
  │         │    └─ Payment (pago imputado al cargo)
  │         ├─ Payment (pago sin cargo asociado)
  │         └─ DepositMovement (garantia: recibida / devuelta / retenida)
  └─ Tenant (inquilino del edificio: DNI / CE / PASAPORTE / RUC)
```

Decisiones:

- **Cada inquilino pertenece a un edificio** (`Tenant.propertyId`). Los edificios no comparten
  padron: si la misma persona alquila en dos edificios, son dos fichas, una por edificio. Por eso
  el documento es unico por edificio (`@@unique([propertyId, docType, docNumber])`) y no global.
- **Una unidad no puede tener dos contratos activos con fechas que se cruzan.** `createLease()`
  lo rechaza, y `startLease()` corre en una transaccion: si falla un paso, no se guarda nada.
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
- **El alquiler cambia por mes de vigencia** (`RentChange`): `Lease.rentCents` es el inicial y
  `rentaVigente()` es la unica fuente del alquiler de un periodo. Un cargo con pagos no se modifica.
- **La garantia y el mes adelantado se tratan distinto**, aunque se cobren el mismo dia:
  ver la seccion siguiente.

## Garantia y mes por adelantado

Al firmar, el inquilino suele entregar dos cosas. Son plata distinta y el sistema las
trata distinto:

- **Mes por adelantado** (`Lease.advanceCents`): es ingreso. Es el alquiler del primer
  periodo del contrato, asi que se registra como un `Payment` normal imputado a ese cargo
  y cuenta en la cobranza.
- **Garantia** (`Lease.depositCents`): **no** es ingreso, es plata ajena en custodia que
  normalmente hay que devolver. Por eso no es un `Payment`: vive en `DepositMovement`, y
  nunca entra en los totales de cobranza del mes.

Cada movimiento de garantia es `RECEIVED` (la entrego), `REFUNDED` (se la devolvimos) o
`RETAINED` (nos la quedamos, con su motivo). El saldo en custodia es
`recibido - devuelto - retenido` (`depositHeldCents()`).

`startLease()` hace el alta completa: crea el contrato, registra la garantia recibida y
carga el mes adelantado como pago del primer periodo.

### Cuando se devuelve

La garantia se devuelve **si el inquilino se va en su fecha**. `depositSettlement()`
propone la liquidacion a partir de tres datos del contrato:

- `endDate`: irse antes del fin pactado es salida anticipada, y la garantia queda retenida.
- `noticeDays` (por defecto 30) y `noticeGivenAt`: sin preaviso suficiente, tambien se retiene.
- La deuda acumulada de alquiler se descuenta de lo que se devuelve, aunque haya salido en fecha.

Es una **propuesta**, no un movimiento: el dueno puede condonar la deuda o descontar danos
que el sistema no conoce. Lo que vale es el `DepositMovement` que se registre.

La salida se registra desde el tablero ("Salida del inquilino"): guarda `movedOutAt` y
`noticeGivenAt`, y pasa el contrato a `ENDED`. Los contratos terminados con saldo en
custodia siguen apareciendo en el tablero hasta que la garantia quede liquidada.

## Estimado del Formulario 1683

`/sunat` muestra, por mes y moneda, el alquiler cobrado (base caja, por fecha de pago) y un
estimado del 5% (`rentaRecibidaPorMes()` en `src/lib/tax.ts`). Es un estimado: confirmar con
el contador.

- Entra el mes por adelantado; la garantia no. Los pagos contra cargos que no son alquiler se
  muestran aparte como "otros cobros (no incluidos)". Un pago sin cargo cuenta como alquiler.
- Redondeo: el estimado total en soles va al sol entero (0.50 hacia arriba), calculado sobre la
  base total. El desglose por edificio y unidad va al centimo. USD queda en dolares, al centimo.

### Pago del 1683

En `/sunat` se registra lo pagado a SUNAT por cada mes (moneda, monto, fecha y numero de orden),
con edicion y borrado. El mes queda "pagado" si tiene algun pago; si no, "pendiente" hasta el dia
del vencimiento (hora de Lima), "vencido" despues y "sin fecha" si no se configuro. La comparacion
contra el estimado es por moneda y con todos los edificios. `estadoMes1683()` y `getPagos1683()`
viven en `src/lib/sunat-pago.ts`.

En el resumen anual (`/sunat/anual`) el estado es por moneda: una moneda sin estimado ni pago en
el mes muestra "Nada que pagar", aunque el vencimiento ya haya pasado.

## Estructura

```
prisma/schema.prisma     modelo de datos y migraciones
prisma/seed.ts           datos de ejemplo
src/proxy.ts             clerkMiddleware: exige sesion en toda ruta privada
src/app/page.tsx         tablero de cobranza del mes
src/app/actions.ts       Server Actions (pagos, cargos, garantia, salida del inquilino)
src/app/contratos        alta (/contratos/nuevo), detalle (/contratos/[id]) y correccion (/contratos/[id]/editar)
src/app/sign-in          pantalla de acceso de Clerk
src/lib/auth.ts          requireGrupo(): sesion + lista blanca de correos
src/lib/mcp/             servidor MCP: requireGrupoMcp, registro de herramientas, config
src/app/mcp              endpoint /mcp (y .well-known/ con los metadatos OAuth)
src/lib/db.ts            Prisma Client (singleton para dev)
src/lib/domain.ts        tipos, opciones validas, estado de cobranza y reglas de la garantia
src/lib/money.ts         centimos y formato es-PE
src/lib/contratos.ts     validacion del alta de contrato y consultas de sus paginas
src/lib/period.ts        periodos mensuales y vencimientos
src/lib/queries.ts       consultas del tablero (con filtro de edificio), cargos, garantias y alta de contratos
```

## Despliegue (Vercel + Turso)

- **CI**: `.github/workflows/ci.yml` corre lint, typecheck y pruebas en cada push a `main` y en cada PR.
- **CD**: Vercel esta conectado al repo de GitHub. Cada push a `main` despliega a produccion y
  cada PR genera un preview. Vercel usa el script `vercel-build`, que genera el cliente de
  Prisma, aplica las migraciones pendientes a Turso (`scripts/migrate-turso.mts`) y construye.
- **Bases**: produccion usa la base Turso `inquilink`, los previews usan `inquilink-preview`.
  Variables en Vercel: `DATABASE_URL` (`libsql://...`) y `DATABASE_AUTH_TOKEN`, ademas de las de Clerk
  e `INQUILINK_ALLOWED_EMAILS`.
- Las migraciones se siguen creando en local con `pnpm run db:migrate`; el build las aplica en Turso
  (registro en la tabla `_turso_migrations`). Para aplicarlas a mano: `pnpm run db:migrate:turso`
  con `DATABASE_URL` y `DATABASE_AUTH_TOKEN` apuntando a la base.

## Pendiente

- ABM de unidades desde la web (hoy solo entran por el seed).
- Recibos en PDF y recordatorios de vencimiento.
- Reporte anual.

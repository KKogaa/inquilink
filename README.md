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
   - En `.env`: `INQUILINK_ALLOWED_EMAILS="tucorreo@ejemplo.com"`. Es la lista del dueno y
     no se edita desde la app. Si esta vacia, en desarrollo cualquier cuenta autenticada entra;
     en produccion (`NODE_ENV=production`) no entra nadie y la pagina avisa que hay que definirla.
   - Los colaboradores se invitan desde `/colaboradores` (solo el dueno): se guardan en la base y
     Clerk les envia el correo de invitacion, asi que el registro puede seguir en *Restricted*.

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
Property (edificio)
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
src/lib/auth.ts          requireOwner(): sesion + lista blanca de correos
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

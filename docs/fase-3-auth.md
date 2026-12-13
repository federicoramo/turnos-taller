# Fase 3 — Autenticación y permisos

> Estado: **ejecutada y verificada** (tests unitarios + integración HTTP contra PostgreSQL real temporal). Pendiente de aprobación antes de la Fase 4.
> Prerrequisitos: Fase 1 (guest checkout), Fase 2 (modelo `users`/`auth_tokens`).

## 1. Objetivo

Implementar la identidad y autorización que usan todas las fases siguientes:

1. Staff con cuenta individual y contraseña (login, sesión revocable, logout).
2. Cliente sin contraseña: cuenta implícita + magic link de un solo uso con vencimiento.
3. Tokens de gestión por turno, ligados a turno+versión, hasheados en DB (regla 9) — la emisión al cliente llega con los recordatorios (Fase 5) y las acciones por botón con la Fase 4.
4. Matriz de permisos por rol y propiedad en lógica pura testeable (regla 12), reutilizada por guards de la API.

## 2. Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Contraseñas staff | `scrypt` de Node (`node:crypto`), formato `scrypt$N$r$p$salt$hash`, N=16384 r=8 p=1, sal 16 B, clave 64 B. Verificación rechaza hashes manipulados/fuera de rango | Cero dependencia nueva; comparación en tiempo constante |
| Sesiones | Token opaco server-side (tabla `auth_tokens`, propósito `sesion`), cookie `httpOnly` + `SameSite=Lax` (+`Secure` solo en producción), TTL 7 días configurable | Revocables al instante (logout probado); sin JWT stateless que no se puede revocar |
| Tokens | `randomBytes(32)` base64url; en DB solo SHA-256 hex (`token_hash`). Vencimiento siempre; magic link y gestión de un solo uso con consumo atómico (`updateMany` con `consumedAt=null`) | Filtración de DB no entrega tokens utilizables |
| Anti-enumeración | Login staff: mismo 401 genérico y verificación scrypt dummy si no hay hash. Magic link request: siempre `202 {accepted:true}`, exista o no la cuenta | No revelar qué emails tienen cuenta |
| Cliente | `POST /auth/staff/login` lo rechaza siempre (CHECK en DB ya impedía `password_hash` en clientes) | Guest checkout Fase 1 §6 |
| Magic link (entrega) | Puerto `AuthTokenMailer`; impl. actual `LogTokenMailer` **solo desarrollo** (en producción throws). Proveedor real en Fase 5 | No cerrar proveedor sin verificar docs/precios oficiales |
| Guards | `SessionGuard` (validación server-side por request) + `RolesGuard`/`@Roles(...)`; `@CurrentUser()` | Regla 12: permisos se validan en servidor, nunca en frontend |
| Permisos de datos | `packages/core`: `canPerformStaffAction`, `canAccessAppointment`, `canOperateOwnAppointment`, `canAccessClient` | Función pura testeada; la Fase 4 la combina con la tabla de transiciones |

Matriz de capacidades staff (en `packages/core/src/permissions.ts:37`):

- `administrador`: todo.
- `recepcionista`: gestionar clientes y operar turnos; **no** usuarios/profesionales/servicios.
- `profesional`: sin acciones de staff; opera solo sus turnos y ve solo los suyos.
- `cliente`: solo lo suyo, y por panel no opera turnos (lo hace por token de gestión, Fase 4).

## 3. Endpoints entregados (API REST, prefijo `/auth`)

| Método/ruta | Uso | Respuestas clave |
|---|---|---|
| `POST /staff/login` | Login staff email+password → cookie de sesión | 200 `{user}`, 401 genérico |
| `POST /magic-link/request` | Pide magic link para cliente | 202 siempre |
| `POST /magic-link/consume` | Consume token (1 uso) → cookie de sesión | 200 `{user}`, 401 si vencido/reusado |
| `POST /logout` | Revoca sesión actual y limpia cookie | 200 |
| `GET /me` | Usuario autenticado (sin datos sensibles) | 200, 401 sin sesión |
| `GET /health` | Liveness simple | 200 `{status:"ok"}` |

Schemas Zod compartidos en `packages/contracts/src/index.ts` (email normalizado trim+lowercase en el contrato, roles, DTOs de auth). La web (Fase 6) consume los mismos schemas para formularios.

## 4. Archivos entregados

| Archivo | Contenido |
|---|---|
| `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` (raíz) | Workspace pnpm (`apps/*` + `packages/*`), `packageManager: pnpm@12.28.0`, allowBuilds para Prisma/esbuild |
| `packages/contracts/src/index.ts` | Contratos Zod: rol, email normalizado, login staff, magic link, usuario público |
| `packages/core/src/permissions.ts` | Matriz de permisos pura por rol/propiedad |
| `packages/core/test/permissions.test.ts` | 10 tests de la matriz (incl. cliente con turno ajeno) |
| `packages/database/src/index.ts` + `package.json` | Paquete `@turnos/database` compilable (`dist`) que exporta `PrismaClient`; cliente generado con Prisma 6.19.3 |
| `apps/api/src/config/env.ts` | Env validado con Zod al arrancar (`DATABASE_URL`, cookie, TTLs, `WEB_BASE_URL`) |
| `apps/api/src/prisma/prisma.service.ts` | `PrismaClient` como servicio Nest con connect/disconnect |
| `apps/api/src/auth/token-crypto.ts` | Tokens opacos, SHA-256, scrypt (hash/verify + dummy anti-timing) |
| `apps/api/src/auth/token-mailer.ts` | Puerto `AuthTokenMailer` + impl. dev-only (producción: falla cerrado) |
| `apps/api/src/auth/auth.service.ts:70` | Login staff, magic link request/consume, sesión, tokens de gestión de turno |
| `apps/api/src/auth/auth.controller.ts` | Endpoints de §3 con cookie httpOnly |
| `apps/api/src/auth/session.guard.ts:27`, `roles.guard.ts:14`, `current-user.decorator.ts`, `roles.decorator.ts` | Autenticación por request y autorización por rol |
| `apps/api/src/main.ts`, `app.module.ts`, `app.controller.ts` | Bootstrap Nest (CORS con credenciales solo al origen web, cookie-parser), `/health` |
| `apps/api/test/token-crypto.spec.ts` | 4 tests unitarios de cripto |
| `apps/api/test/auth.integration.spec.ts` | 9 tests HTTP Supertest contra DB real |

## 5. Cómo se probó (ejecutado en esta máquina)

Sin Docker (no instalado): se levantó un PostgreSQL 19 temporal (puerto 55433, borrado al terminar; no se tocó ninguna base del usuario), se aplicó `prisma migrate deploy` y se corrieron:

```powershell
corepack pnpm install
$env:DATABASE_URL = "postgresql://postgres@127.0.0.1:55433/turnos_fase3_test"
corepack pnpm -r --if-present run test     # core 10 + api 13 = 23 tests OK
corepack pnpm -r --if-present run typecheck
corepack pnpm -r --if-present run build
```

Resultados de integración (`auth.integration.spec.ts`, 9/9): health; login inválido 401; login staff OK con cookie `httpOnly` y `/me` sin `passwordHash`; `/me` sin sesión 401; cliente rechazado en login staff; magic link sin filtrar existencia (202 sin mail para email inexistente, 202 con mail para cliente), consume con sesión y **reuso rechazado**; magic vencido 401; logout revoca la sesión; token de gestión ligado a turno+versión (versión distinta rechazada) y de un solo uso.

Nota de entorno: los scripts raíz `build/test/typecheck` invocan `pnpm` pelado; en esta máquina pnpm solo existe vía Corepack, por eso arriba se ejecutó el recursivo con `corepack pnpm -r`. En CI o con `corepack enable`, `pnpm test` directo funciona igual.

## 6. Criterios de aceptación

- [x] Staff inicia/cierra sesión; la sesión se revoca en servidor al hacer logout.
- [x] Cliente entra solo por magic link de un uso y vencimiento; reuso y vencidos rechazados.
- [x] Ningún endpoint devuelve `passwordHash` ni tokens; DB solo guarda hashes.
- [x] Matriz rol/propiedad testeada (10 tests) y reutilizable por guards.
- [x] Guardas `SessionGuard`/`RolesGuard` listos para los módulos de turnos (Fase 4).

## 7. Pendientes (explícitos)

1. **Entrega real del magic link por email** → Fase 5 (proveedor transaccional; verificar docs/precios oficiales). Hoy: dev-only por log; en producción el puerto falla cerrado.
2. **Alta de usuarios staff** (endpoint/pantalla de admin) → Fase 6 (panel). No hay registro público: correcto por diseño. El primer administrador se siembra en Fase 7 (script con variables de entorno, sin credenciales en repo).
3. **OpenAPI** (`@nestjs/swagger`) → se suma con los endpoints de turnos de la Fase 4 para documentar todo junto.
4. **Rate limiting** de login/magic-request/reserva pública → con los endpoints públicos de la Fase 4 (middleware/guards; librería a verificar ahí).
5. **Token de gestión en la Fase 4**: `consumeAppointmentToken` hoy valida y consume en dos pasos; la acción concreta (confirmar/cancelar) debe ejecutarse en la **misma transacción** que consume el token, para que el consumo sea condición de la mutación.
6. La página web `/mi-cuenta?token=...` que lee el magic link → Fase 6 (debe borrar el token de la URL tras consumirlo).

### Resumen de decisiones y pendientes (cierre de fase)

- **Decidido:** sesiones server-side revocables con cookie httpOnly; scrypt nativo sin dependencias; tokens SHA-256 con consumo atómico; matriz de permisos pura en `packages/core`.
- **Verificado ejecutando:** 23 tests (10 core + 13 API) + typecheck + build contra PostgreSQL real.
- **Pendiente:** email real (Fase 5), alta de staff (Fase 6), OpenAPI y rate limiting (Fase 4), y tu aprobación para seguir a la Fase 4 (disponibilidad y turnos).

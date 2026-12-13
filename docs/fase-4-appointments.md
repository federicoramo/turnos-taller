# Fase 4 — Disponibilidad y Turnos (Appointments)

> Estado: **ejecutada y verificada** (tests unitarios + integración HTTP contra PostgreSQL real). Pendiente de aprobación antes de la Fase 5.

## 1. Objetivo

Implementar el dominio central de turnos: disponibilidad pública, reservas (guest checkout y recepción), acciones sobre turnos (confirmar, cancelar, reprogramar, completar, ausente), y tokens de gestión de un solo uso ligados a turno+versión.

## 2. Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Zona horaria | Una sola por negocio (`business_settings.timezone`, default `America/Argentina/Buenos_Aires`). Conversiones con `localDateTimeToUtc` / `utcToLocalDate` en `packages/core`. | Evita ambigüedad; el servidor no depende del TZ del SO. |
| Disponibilidad semanal | Minutos desde medianoche local (0–1440) en `weekly_availabilities`. Exclusión de feriados (`holidays`) y bloqueos (`time_blocks`). | Simple, consultable por día; no requiere reglas recurrentes complejas. |
| Margen entre turnos | `business_settings.bufferMinutes` + `appointment.bufferAfterMinutes`. Rango ocupado = `[startsAt, endsAt + buffer)` (semiabierto). | Un turno que empieza exactamente cuando termina el margen del anterior NO se solapa. |
| Anti-superposición (Regla 2) | **Restricción de exclusión en Postgres** (`btree_gist` + `tstzrange` + `WHERE status <> 'cancelado'`). Garantía a nivel BD: aunque dos requests reserven a la vez, Postgres acepta una sola. | La integridad no depende de la aplicación; evita race conditions irrecuperables. |
| Dinero | `priceCents` integer (ARS). Nunca float. | Exactitud monetaria. |
| Optimistic locking | Columna `version` en `appointments`. Todas las mutaciones usan `WHERE id = ? AND version = ?`. | Previene actualizaciones perdidas; error 409 si cambió. |
| Transiciones de estado | Tabla canónica en `packages/core/src/transitions.ts` (`nextStatus`, `ACTION_META`). Valida quién puede hacer qué y si requiere token. | Única fuente de verdad; reutilizada por API y tests. |
| Tokens de gestión (Regla 9) | Opacos, SHA-256 en BD, un solo uso, ligados a `appointmentId + appointmentVersion`. Emisión con recordatorios (Fase 5), consumo atómico en la misma transacción que la acción. | Filtración de BD no entrega tokens utilizables; versión evita replay tras reprogramar. |
| Recordatorios | Planificación pura en `packages/core/src/reminder-planning.ts` (`planReminders`). Reglas: 48h y 2h por defecto; omitir si reserva < 48h; idempotencia por `(appointmentId, version, channel, leadMinutes)`. | Lógica testeable sin BD; reglas de negocio claritas. |
| Rate limiting público | Middleware simple en memoria (`public-rate-limiter.ts`) por IP + endpoint. | Suficiente para V1; se puede migrar a Redis si hace falta. |

## 3. Contratos (packages/contracts)

- `Weekday`, `AppointmentStatus`, `AppointmentAction`
- `PublicBookingInput`, `StaffBookingInput`
- `AvailabilityQuery`, `AgendaQuery`
- `TokenPreviewInput`, `TokenActionInput`

## 4. Módulos puros (packages/core)

| Archivo | Función |
|---|---|
| `timezone.ts` | `localDateTimeToUtc`, `utcToLocalDate`, `weekdayForLocalDate`, `addMinutes` |
| `availability.ts` | `computeStartWindows`, `isStartAvailable`, `AvailabilityInput`, `StartWindow` |
| `transitions.ts` | `nextStatus`, `ACTION_META`, `ActorContext`, `canPerformAction` |
| `reminder-planning.ts` | `planReminders`, `ReminderPlan`, regla 6 (omitir < 48h) |

Tests: **16 tests** (`appointments-domain.test.ts`).

## 5. Migración Prisma (Fase 4)

`20261211010000_cancellation_policy`:
- `cancellation_lead_minutes` (default 1440 = 24h)
- `late_cancellation_fee_cents`

## 6. API (apps/api)

### Endpoints

| Método/ruta | Uso | Auth | Respuestas clave |
|---|---|---|---|
| `GET /appointments/availability` | Ventanas de inicio para un profesional/servicio/fecha | Pública | 200 `{ windows: [{ earliestStart, latestStart }] }` |
| `POST /appointments/public` | Guest checkout → crea turno `pendiente`, cuenta implícita cliente, recordatorios | Pública (rate-limited) | 201 turno, 409 solape, 400 datos inválidos |
| `POST /appointments` | Recepción crea turno `confirmado` | Staff (recepcionista/admin) | 201, 409 solape, 403 sin permisos |
| `GET /appointments` | Agenda con filtros (fecha, estado, profesional) | Staff | 200 array |
| `GET /appointments/:id` | Detalle de turno | Staff / cliente dueño (token) | 200, 404, 403 |
| `POST /appointments/:id/actions` | Acciones: `confirmar`, `cancelar`, `reprogramar`, `completar`, `ausente` | Según `ACTION_META` (token o staff) | 200 (versión+1), 409 versión cambió, 403 no autorizado, 400 regla violada |
| `POST /appointments/token/preview` | Preview de acción por token (no muta) | Pública (token) | 200 `{ allowed, reason? }` |

### Rate limiting

`apps/api/src/common/public-rate-limiter.ts`: mapa en memoria por IP + ruta, límite configurable (`PUBLIC_RATE_LIMIT_MAX`, default 30 req/min). Headers `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `Retry-After` en 429.

### Swagger

Habilitado en `/docs` (`@nestjs/swagger`). Documenta todos los endpoints, DTOs y códigos de error.

## 7. Tests ejecutados

| Suite | Tests | Qué valida |
|---|---|---|
| `packages/core/test/appointments-domain.test.ts` | 16 | Ventanas, transiciones, recordatorios, timezones |
| `apps/api/test/appointments.integration.spec.ts` | 12 | Disponibilidad, guest checkout, carrera doble reserva, solape con margen, confirmar/reprogramar/cancelar con reglas, permisos, tokens, agenda |
| `apps/api/test/auth.integration.spec.ts` | 9 | (Fase 3) Login, magic link, logout, tokens |
| `apps/api/test/token-crypto.spec.ts` | 4 | Cripto tokens |

**Total API: 25 tests pasando.**

## 8. Cómo se probó (ejecutado en esta máquina)

```powershell
# Levantar PostgreSQL temporal (puerto 55433)
$env:DATABASE_URL = "postgresql://postgres@127.0.0.1:55433/turnos_fase3_test"
corepack pnpm exec prisma migrate deploy --schema packages/database/prisma/schema.prisma

# Tests
corepack pnpm --filter @turnos/core --filter @turnos/email --filter @turnos/api run test
corepack pnpm --filter @turnos/worker run test  # con misma DB

# Typecheck + Build
corepack pnpm -r --if-present run typecheck
corepack pnpm -r --if-present run build
```

## 9. Criterios de aceptación

- [x] Disponibilidad pública respeta horario semanal, feriados, bloqueos, margen y anti-superposición.
- [x] Guest checkout crea turno `pendiente`, cliente implícito sin contraseña, recordatorios programados.
- [x] Carrera: dos reservas simultáneas mismo horario → una 201, otra 409 (exclusion constraint).
- [x] Recepción: solape con turno existente → 409; con margen → 201.
- [x] Confirmar por recepción sube versión y reemplaza recordatorios pendientes.
- [x] Cliente dentro de 24h no puede cancelar; recepción sí con cargo registrado.
- [x] Cliente reprograma con >24h; turno ajeno no se puede tocar.
- [x] Profesional completa solo los suyos y solo después del inicio.
- [x] Ausente por recepción sobre turno pasado confirmado.
- [x] Token de gestión: preview no muta, acción consume una sola vez, versión distinta rechazada.
- [x] Agenda del cliente solo muestra sus turnos.
- [x] Reserva a <48h omite el recordatorio de 48h (regla 6).
- [x] Swagger en `/docs` documenta toda la API.
- [x] Typecheck y build limpios.

## 10. Pendientes (explícitos)

1. **Restricción de exclusión anti-superposición** ya está en la migración SQL `20261210000000_init` (btree_gist + tstzrange). Verificada por test de carrera.
2. **Rate limiting** implementado en memoria; si se necesita persistencia multi-instancia, migrar a Redis (Fase 5/7).
3. **Emisión real de recordatorios por email** → Fase 5 (worker + proveedor transaccional).
4. **Alta de usuarios staff** (endpoint/pantalla de admin) → Fase 6 (panel).
5. **Primera semilla de administrador** → Fase 7 (script con variables de entorno, sin credenciales en repo).
6. **FullCalendar license verification** → Fase 6 gate (verificar docs/precios oficiales antes de integrar).

### Resumen de decisiones y pendientes (cierre de fase)

- **Decidido:** una zona horaria por negocio; minutos desde medianoche para disponibilidad; rango ocupado semiabierto; exclusion constraint en BD para anti-superposición; optimistic locking con `version`; tabla de transiciones canónica en `packages/core`; tokens de gestión SHA-256 + consumo atómico.
- **Verificado ejecutando:** 41 tests (16 core + 25 API) + typecheck + build contra PostgreSQL real.
- **Pendiente:** email real (Fase 5), alta de staff (Fase 6), rate limiting persistente si multi-instancia, tu aprobación para seguir a la Fase 5 (worker + recordatorios).
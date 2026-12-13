# Fase 4 — Disponibilidad y turnos

> Estado: **ejecutada y verificada** (dominio unitario + integración HTTP con carrera concurrente real). Pendiente de aprobación antes de la Fase 5.
> Decisiones del negocio incorporadas: duración **global** por servicio · cliente cancela/reprograma hasta **24 h antes** (dentro de ese plazo solo recepción, con cargo registrable) · profesional completa/ausenta sus turnos; recepción cualquiera.

## 1. Objetivo

Reserva, disponibilidad y ciclo de vida del turno funcionando de punta a punta en la API, con las reglas de negocio validadas en servidor y garantizadas también por DB:

- Disponibilidad calculada por horario semanal, duración, margen, feriados, bloqueos y turnos existentes.
- Reservar (web pública guest + panel), confirmar, reprogramar, cancelar, completar y marcar ausente.
- Agenda por rango (diaria/semanal) y disponibilidad pública por profesional/servicio/fecha.
- Anticipación de cancelación de 24 h para el cliente; cargo por cancelación tardía registrable (sin pagos en el MVP).
- Recordatorios nacidos correctamente al reservar/reprogramar/confirmar (el **envío** es Fase 5).

## 2. Dominio puro (`packages/core`)

| Pieza | Archivo | Qué hace |
|---|---|---|
| Conversión de zona | `timezone.ts:53` | `localDateTimeToUtc` (offset iterativo con `Intl`), `weekdayForLocalDate`, `utcToLocalDate`. Argentina sin DST hoy; el algoritmo absorbe un cambio de DST en fechas normales |
| Disponibilidad | `availability.ts:84` | `computeStartWindows`: horario semanal − pasado − bloqueos − turnos ocupados (incl. su margen). Devuelve ventanas `[earliestStart, latestStart]` ya descontando duración + margen propio del turno nuevo |
| Estados/transiciones | `transitions.ts` | Tabla cerrada (§4) + `canActorPerform` por rol/propiedad/plazo |
| Planificación de recordatorios | `reminder-planning.ts:17` | Filas `pendiente`/`omitido` según anticipación al reservar (regla 6); el worker las envía en Fase 5 |

Reglas finas verificadas por test:

- Intervalos semiabiertos `[)`: un turno que termina (con margen) exactamente cuando empieza otro **no** solapa; 1 minuto después del borde, sí. Hubo 3 expectativas de test corregidas contra esta semántica durante el desarrollo (el dominio estaba bien).
- Feriado = día completo sin disponibilidad. Bloqueo parte el día. El pasado nunca es reservable.
- El margen del turno **nuevo** también descuenta: no se puede terminar pegado al turno siguiente sin respetar el buffer.

## 3. Endpoints (`apps/api/src/appointments/`)

| Método/ruta | Auth | Uso |
|---|---|---|
| `POST /appointments/public` | Pública (rate limit 5/10 min por IP+email, en memoria single-instancia) | Guest checkout: crea cliente + cuenta implícita si no existen |
| `GET /appointments/availability?professionalId&serviceId&date` | Pública | Ventanas de inicio para la reserva online |
| `POST /appointments/token/preview` | Token de gestión | Vista previa del link; **no muta** (regla 9) |
| `POST /appointments` | Sesión admin/recepción | Alta desde panel |
| `GET /appointments?from&to&professionalId?&status?` | Sesión | Agenda; cliente/profesional quedan forzados a lo suyo en el servicio |
| `POST /appointments/:id/actions` | Sesión **o** token de gestión | `confirmar/cancelar/reprogramar/completar/ausente` |

OpenAPI: `@nestjs/swagger` **11.0.0** (la v12 es ESM-only e incompatible con el runtime CJS/Jest de la API; se verificó fallando y se bajó de línea). Documentos en `/docs` fuera de producción (`main.ts`).

## 4. Máquina de estados y actores (regla 1)

```text
pendiente  --confirmar-->    confirmado
pendiente  --cancelar-->     cancelado
pendiente  --reprogramar-->  pendiente   (sube versión)
confirmado --reprogramar-->  confirmado  (sube versión)
confirmado --cancelar-->     cancelado
confirmado --completar-->    completado
confirmado --ausente-->      ausente
cancelado / completado / ausente: terminales
```

| Actor | confirmar | cancelar | reprogramar | completar | ausente |
|---|---|---|---|---|---|
| Administrador / recepción | cualquiera | cualquiera (con cargo si <24 h) | cualquiera | cualquiera* | cualquiera* |
| Profesional | los suyos | los suyos | los suyos | los suyos* | los suyos* |
| Cliente (sesión o token) | los suyos | los suyos, ≥24 h antes | los suyos, ≥24 h antes | — | — |

\* Solo una vez iniciado el horario del turno (400 antes).

Detalles de implementación que importan:

- **Versión:** sube en confirmar/cancelar/reprogramar. Al subir, los recordatorios `pendiente/fallido` de la versión anterior se cancelan y se planifican los de la nueva versión/fecha (caso «reprogramar con recordatorios pendientes» cubierto y testeado). Los ya `enviado` quedan como historia.
- **Token de gestión:** se valida antes que la transición (token reusado = 401 aunque el turno ya esté cancelado) y se **consume dentro de la misma transacción** que muta el turno: consumo y cambio confirman o revientan juntos.
- **Carrera de reserva:** doble chequeo — disponibilidad en aplicación + restricción de exclusión de DB. El error `23P01`/unique del constraint se traduce a `409` (verificado con dos POST HTTP **simultáneos de verdad**: uno 201, otro 409).
- **Cargo tardío:** `lateFeeCents` solo lo acepta recepción dentro de las 24 h; fuera de plazo con cargo > 0 → 400. Queda en `appointments.late_cancellation_fee_cents` (migración `20261211010000_cancellation_policy`, junto a `business_settings.cancellation_lead_minutes = 1440`). Sin pasarela: el cobro se hace fuera del sistema en el MVP.
- **Optimistic locking:** la acción actualiza `WHERE id AND version = ?`; si otro proceso tocó el turno, la acción falla con 409 en vez de pisar el cambio.

## 5. Archivos entregados

| Archivo | Contenido |
|---|---|
| `packages/core/src/timezone.ts`, `availability.ts`, `transitions.ts`, `reminder-planning.ts` | Dominio puro de la fase |
| `packages/core/test/appointments-domain.test.ts` | 16 tests (zona horaria, ventanas, transiciones, plazo 24 h, planificación) |
| `packages/contracts/src/index.ts` (sección Fase 4) | Zod: reserva pública/staff, acciones, disponibilidad, agenda, preview por token |
| `packages/database/prisma/migrations/20261211010000_cancellation_policy/` | `cancellation_lead_minutes` (default 1440) + `late_cancellation_fee_cents` |
| `apps/api/src/appointments/appointments.service.ts:120` | Disponibilidad, alta pública/staff, agenda, preview y acciones transaccionales |
| `apps/api/src/appointments/appointments.controller.ts:49` | Endpoints de §3 (sesión, roles o token) |
| `apps/api/src/appointments/public-rate-limiter.service.ts` | Límite en memoria para la reserva pública |
| `apps/api/src/auth/auth.service.ts` | `validateAppointmentTokenByRaw` para el preview del link |
| `apps/api/test/appointments.integration.spec.ts` | 12 tests HTTP incl. carrera concurrente |

## 6. Cómo se probó (ejecutado en esta máquina)

PostgreSQL 19 temporal (puerto 55434, borrado al terminar) + `prisma migrate deploy` (2 migraciones) y:

```powershell
corepack pnpm -r --if-present run test        # 51 tests OK (26 core + 25 API)
corepack pnpm -r --if-present run typecheck   # OK
corepark pnpm -r --if-present run build        # OK
```

Integración destacada: disponibilidad con margen/feriado; guest checkout con cuenta implícita y recordatorios; **carrera simultánea 201/409**; solape y borde de margen por panel; confirmar reemplaza recordatorios; cliente <24 h → 403 y recepción cancela con cargo 5000 registrado; reprogramación >24 h del cliente y rechazo al ajeno; profesional completa solo lo suyo y ya iniciado; ausente por recepción; token preview sin mutar + consumo único; agenda acotada al cliente; reserva <48 h omite el recordatorio de 48 h.

## 7. Criterios de aceptación

- [x] Disponibilidad respeta horario, duración, margen, feriados, bloqueos y turnos.
- [x] Reserva pública y de panel; la DB impide el doble booking incluso concurrente.
- [x] Transiciones y actores según §4, con plazo de 24 h del cliente y cargo tardío registrable.
- [x] Reprogramar/confirmar deja recordatorios coherentes con la nueva versión (envío: Fase 5).
- [x] Agenda diaria/semanal por rango con alcance por rol/propiedad.

## 8. Pendientes (explícitos)

1. **CRUD de catálogo** (clientes, profesionales, servicios, horarios, feriados, bloqueos): los datos hoy se siembran por Prisma/SQL. Los endpoints de gestión quedan junto al panel en la **Fase 6** (antes: Fase 4-bis si se los necesita para probar la UI).
2. **Envío de recordatorios** (worker BullMQ, reintentos, incierto, reconciliación, webhooks): **Fase 5**. Acá solo nacen las filas correctamente.
3. **Rate limit distribuido**: el actual es en memoria de una instancia; con Redis en Fase 5/7 se mudará si la API se escala.
4. **Slots de grilla**: la disponibilidad devuelve ventanas continuas; la UI de Fase 6 elige la grilla de inicio (sugerido 15 min) sobre esas ventanas.
5. **GGrace de ausencia**: «ausente» se permite desde el inicio del turno; un plazo de gracia (ej. 15 min) sería política nueva, no inventada acá.

### Resumen de decisiones y pendientes (cierre de fase)

- **Decidido e implementado:** duración global, plazo cliente 24 h con cargo registrable sin pagos, matriz de actores §4, versión+recordatorios acoplados, doble chequeo de disponibilidad (app + exclusión DB), OpenAPI con Swagger v11.
- **Verificado ejecutando:** 51 tests + typecheck + build, incluida la carrera concurrente real.
- **Pendiente:** envío de recordatorios (Fase 5), CRUD de catálogo + panel (Fase 6), y tu aprobación para seguir.

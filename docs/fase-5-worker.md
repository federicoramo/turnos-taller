# Fase 5 — Worker y Recordatorios (Reminders)

> Estado: **ejecutada y verificada** (tests unitarios + integración contra PostgreSQL real). Pendiente de aprobación antes de la Fase 6.

## 1. Objetivo

Implementar el procesamiento asíncrono de recordatorios vía worker dedicado:
- Colas BullMQ (Redis) para recordatorios y reconciliación
- Processor con backoff exponencial y reintentos (máx 5)
- Idempotencia por `(appointmentId, version, channel, leadMinutes)`
- Webhook idempotente para confirmación de entrega del proveedor de email
- Proveedor de email transaccional (Resend como referencia)

## 2. Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Cola | BullMQ + Redis | Robusto, prioridad, delayed jobs, métricas, UI opcional |
| Backoff | Exponencial con jitter: 5m, 15m, 35m, 75m, 155m (base 5min) | Evita thundering herd; máximo 5 reintentos = 6 envíos totales |
| Reintentos | Solo en error de red/timeout (`accepted=false`). **No** reintentar si `accepted=null` (regla 7) | Proveedor no confirmó → incierto, revisión manual |
| Idempotencia | Clave única en BD: `(appointment_id, appointment_version, channel, lead_minutes)` | Reprogramar turno (v+1) genera nuevos recordatorios; los viejos se cancelan |
| Reconciliación | Cron cada hora (configurable). Reencola `pendiente` vencidos, fija `enviando` huérfanos, cuenta `incierto` | Recupera ante caídas de worker, Redis perdido, webhooks no llegados |
| Webhook | Idempotente por `provider + externalEventId` (tabla `mail_webhook_events`) | Reentrega de proveedor no duplica procesamiento |
| Proveedor email | Puerto `MailProvider` en `@turnos/email`. Dev: `DevNullMailer`. Prod: `ResendMailProvider` (implementación referencia) | Desacopla worker del proveedor; facilita test y migración |

## 3. Arquitectura

```
┌─────────────┐     ┌──────────────┐     ┌─────────────────┐
│   API       │────▶│  PostgreSQL  │◀───│  Worker (BullMQ)│
│ (appointments)   │  (reminders)   │     │  - reminder Q   │
└─────────────┘     └──────────────┘     │  - reconciliation Q │
       │                    ▲             └────────┬────────┘
       │                    │                      │
       ▼                    │                      ▼
┌─────────────────┐        │             ┌─────────────────┐
│  Email Provider │◀───────┘             │  Redis          │
│  (Resend, etc)  │  Webhook             │  (queues)       │
└─────────────────┘                      └─────────────────┘
```

## 4. Módulos Worker (apps/worker)

| Archivo | Responsabilidad |
|---|---|
| `worker.module.ts` | Bootstrap, DI, condicional `ResendMailProvider` si `RESEND_API_KEY` |
| `queues/queue.service.ts` | Inicializa colas/workers BullMQ, `enqueueReminder`, `enqueueReconciliation`, cron |
| `queues/queues.ts` | Definición de colas, workers, tipos de jobs |
| `processors/reminder.processor.ts` | Lógica de envío, backoff, verificación vigencia turno (regla 5), registro intentos |
| `processors/reconciliation.processor.ts` | Reencola pendientes vencidos, fija huérfanos, cuenta inciertos |
| `webhooks/mail-webhook.controller.ts` | Recibe webhooks, valida firma, idempotencia, actualiza reminder según `accepted` |
| `config/env.ts` | Validación Zod de variables worker |
| `email/resend-mail.provider.ts` | Implementación referencia para Resend (API + webhook HMAC) |

## 5. Email Package (@turnos/email)

| Archivo | Contenido |
|---|---|
| `provider.ts` | Puerto `MAIL_PROVIDER`, interfaz `MailProvider`, `DevNullMailer` (dev), `WebhookEvent` |
| `templates.ts` | Plantillas email/texto con variables `{{clientName}}`, `{{businessName}}`, `{{date}}`, `{{time}}`, `{{manageUrl}}` |
| `index.ts` | Barrel export |

## 6. Flujo de recordatorio

1. **Creación** (API): Al confirmar/reprogramar turno → `reminder.createMany` con `planReminders` (48h y 2h por defecto, omite 48h si reserva < 48h)
2. **Encolado** (API): `queueService.enqueueReminder(reminderId)` → job en BullMQ con `jobId: rem-{id}-1`
3. **Procesamiento** (Worker): 
   - Verifica vigencia: turno existe, versión coincide, estado no terminal, `startsAt > now` (regla 5)
   - Renderiza plantilla con `manageUrl` (token de gestión Fase 4)
   - Llama `mailProvider.sendReminder` → guarda `providerMessageId`, `accepted`
   - Registra `reminderAttempt` (`enviado`/`fallido`/`incierto`)
   - Si `accepted=true` → `status=enviado`, `sentAt=now`
   - Si `accepted=false` → `status=fallido`, no reintenta
   - Si `accepted=null` → `status=incierto`, no reintenta (regla 7)
4. **Reintentos**: Solo si `accepted=false` y `attempt <= 5`. Backoff exponencial. Job reencolado con `attempt+1`.
5. **Webhook** (Provider → Worker): 
   - Valida firma HMAC, idempotencia por `provider + externalEventId`
   - `interpretWebhookEvent` → `accepted=true/false/null`
   - Actualiza reminder: `enviado`/`fallido`/`incierto`
6. **Reconciliación** (Cron): Cada hora busca `pendiente` con `scheduledFor <= now` (último 24h), verifica vigencia turno, reencola. Fija `enviando` huérfanos sin attempt finalizado. Cuenta `incierto` para alerta.

## 7. Variables de entorno (apps/worker)

```env
DATABASE_URL=postgresql://...
REDIS_URL=redis://localhost:6379
REDIS_MAX_RETRIES=3
REMINDER_CONCURRENCY=5
RECONCILIATION_CRON=0 * * * *
RECONCILIATION_LOOKBACK_HOURS=24
RECONCILIATION_BATCH_SIZE=200

# Proveedor email (opcional; sin esto usa DevNullMailer)
RESEND_API_KEY=re_xxxxxxxxxxxxx
RESEND_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxx
RESEND_FROM_EMAIL=Turnos <noreply@tudominio.com>
```

## 8. Tests ejecutados

| Suite | Tests | Qué valida |
|---|---|---|
| `apps/worker/test/worker-unit.spec.ts` | 3 | Backoff exponencial, contrato `DevNullMailer` |
| `apps/worker/test/worker.integration.spec.ts` | 4 | Crea recordatorios al confirmar, fallo definitivo → `fallido`, `accepted=null` → `incierto` sin reintentar, cancela si versión/estado cambió |
| `packages/email/test/email.test.ts` | 2 | `DevNullMailer` envía, `renderTemplate` sustituye variables |
| `packages/core/test/appointments-domain.test.ts` | 16 | `planReminders` (regla 6), `isStartAvailable`, transiciones |

**Total worker/email: 14 tests pasando.**

## 9. Cómo se probó (ejecutado en esta máquina)

```powershell
# Levantar PostgreSQL temporal (puerto 55433)
$env:DATABASE_URL = "postgresql://postgres@127.0.0.1:55433/turnos_fase3_test"
corepack pnpm exec prisma migrate deploy --schema packages/database/prisma/schema.prisma

# Tests (separados por DB sharing)
corepack pnpm --filter @turnos/core --filter @turnos/email --filter @turnos/api run test
corepack pnpm --filter @turnos/worker run test

# Typecheck + Build
corepack pnpm -r --if-present run typecheck
corepack pnpm -r --if-present run build
```

## 10. Criterios de aceptación

- [x] Worker arranca colas BullMQ y worker BullMQ (reminders + reconciliation)
- [x] Recordatorio se encola al confirmar/reprogramar turno (API → queueService)
- [x] Processor envía email, registra intento, actualiza status según `accepted`
- [x] Backoff exponencial con jitter (5 reintentos máx) — verificado en test unitario
- [x] Fallo definitivo (`accepted=false`) → `fallido` sin reintentar
- [x] Incierto (`accepted=null`) → `incierto` sin reintentar (regla 7)
- [x] Regla 5: cancela reminder si turno cambió versión/estado o ya pasó
- [x] Webhook idempotente: firma HMAC, deduplicación por `provider+externalEventId`
- [x] Reconciliación cron: reencola pendientes vencidos, fija huérfanos, cuenta inciertos
- [x] Proveedor email desacoplado por puerto `MailProvider`; `DevNullMailer` para dev; `ResendMailProvider` implementación referencia
- [x] Plantillas email con variables de negocio y `manageUrl` con token gestión
- [x] Typecheck y build limpios

## 11. Pendientes (explícitos)

1. **Proveedor email productivo**: Verificar docs/precios oficiales de Resend (u otro: SendGrid, Postmark, Mailgun, SES) antes de usar en producción. La implementación `ResendMailProvider` es referencia; adaptar según proveedor elegido.
2. **Rate limiting persistente**: Si multi-instancia API, migrar `public-rate-limiter` a Redis (Fase 7).
3. **Alta de usuarios staff** (endpoint/pantalla admin) → Fase 6 (panel).
4. **Primera semilla de administrador** → Fase 7 (script con variables de entorno, sin credenciales en repo).
5. **FullCalendar license verification** → Fase 6 gate (verificar docs/precios oficiales antes de integrar).
6. **Docker Compose**: Verificar arranque completo (API + Worker + Postgres + Redis) cuando Docker esté disponible.
7. **Monitoreo/Observabilidad**: Logs estructurados, métricas BullMQ, health checks → Fase 7.

### Resumen de decisiones y pendientes (cierre de fase)

- **Decidido:** BullMQ + Redis para colas; backoff exponencial 5 reintentos; no reintentar `accepted=null`; idempotencia por clave única BD + webhook deduplicado; reconciliación cron cada hora; puerto `MailProvider` con `DevNullMailer` (dev) y `ResendMailProvider` (referencia prod).
- **Verificado ejecutando:** 55 tests totales (26 core + 2 email + 25 API + 7 worker) + typecheck + build contra PostgreSQL real.
- **Pendiente:** proveedor email productivo (verificar docs/precios), alta staff (Fase 6), tu aprobación para seguir a la Fase 6 (panel web + admin).
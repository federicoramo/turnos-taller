# Fase 2 — Modelo de datos y migraciones

> Estado: **ejecutada y verificada contra PostgreSQL real** (ver §5). Pendiente de aprobación del usuario antes de la Fase 3.
> Base: `docs/fase-1-arquitectura.md` (supuestos V1–V7).

## 1. Objetivo

Bajar a schema + migración SQL todo lo que la Fase 1 dejó como decisión, de modo que las reglas críticas se cumplan **en la base** y no solo en código:

1. Anti-superposición de turnos por profesional con restricción de exclusión (regla 2).
2. Instantes en `timestamptz`; horarios semanales en minutos locales del negocio (regla 3).
3. Recordatorios con clave única por turno/versión/canal/anticipación (regla 4) y registro de intentos para reintentos e incertidumbre (regla 7).
4. Roles y cuentas alineados con guest checkout: cliente implícito sin contraseña vía link mágico, staff con contraseña (Fase 1 §6, regla 12).
5. Tokens de acción/autenticación hasheados con vencimiento (regla 9) y registro idempotente de webhooks (regla 10), a nivel modelo.

Fuera de esta fase: lógica de disponibilidad y transiciones (Fase 4), emisión de recordatorios (Fase 5), autenticación endpoints (Fase 3).

## 2. Modelo resultante

| Tabla | Para qué | Notas |
|---|---|---|
| `business_settings` | Fila única (id=1): zona horaria, margen entre turnos, anticipaciones de recordatorio (default 2880/120 min = 48 h/2 h) | Sembrada por la migración |
| `clients` | Cliente (también el que reservó como invitado) | Email único normalizado (lo normaliza la app); `whatsapp_opt_in` + fecha (regla 11) |
| `professionals` | Profesional como entidad de negocio | Independiente de su usuario de login |
| `users` | Cuentas: `administrador`, `recepcionista`, `profesional`, `cliente` | CHECK por rol: cliente ⇔ `client_id` y sin contraseña; profesional ⇔ `professional_id` con contraseña; staff ⇔ sin vínculo con contraseña |
| `services` | Catálogo: duración y precio globales (V3) | Precio en centavos (`price_cents`), `currency` ARS |
| `professional_services` | Qué servicios ofrece cada profesional | PK compuesta; sin override de duración/precio (V3) |
| `weekly_availabilities` | Horario semanal por profesional | `weekday` MON–SUN + `start_minute`/`end_minute` (0–1440, hora local del negocio) |
| `holidays` | Feriados por fecha (`DATE` local del negocio) | Fecha única; recurrencia anual se carga por año en el MVP |
| `time_blocks` | Bloqueos puntuales por profesional | Rango `timestamptz` + motivo + quién lo creó |
| `appointments` | Turno: cliente/profesional/servicio, estado, rango `[starts_at, ends_at)`, snapshots de duración/margen/precio, `version` optimista | Exclusión anti-solape (§3); `source` publica/staff |
| `appointment_status_history` | Auditoría de transiciones (quién, de→a, motivo) | `changed_by` null = sistema/acción por token |
| `reminders` | Recordatorio planificado por turno/versión/canal/anticipación | Única `(appointment_id, appointment_version, channel, lead_minutes)`; estados `pendiente/enviando/enviado/fallido/omitido/incierto/cancelado`; `next_attempt_at` para backoff |
| `reminder_attempts` | Cada intento de envío: número, resultado (`enviado/fallido/incierto`), id del proveedor, error | Única `(reminder_id, attempt_number)` |
| `auth_tokens` | Tokens hasheados: `magic_login`, `sesion`, `gestion_turno` | CHECK de alcance por propósito; `gestion_turno` liga turno+versión; vencimiento + consumed/revoked |
| `mail_webhook_events` | Eventos recibidos del proveedor de email | Única `(provider, external_event_id)` para tolerar duplicados (regla 10) |

Decisiones de modelado a destacar:

- **Snapshot en el turno** (`duration_minutes`, `buffer_after_minutes`, `price_cents`, `currency`): cambiar el precio de un servicio o el margen del negocio después no reescribe turnos ya reservados.
- **`version` en `appointments`** arranca en 1 y sube con cada cambio material (reprogramar, cancelar, confirmar). Los recordatorios guardan la versión vigente al programarse; el worker compara antes de enviar (regla 5).
- **IDs `uuid`**, dinero en centavos, horarios semanales en minutos: se evitan floats para dinero y tipos `TIME` con zona ambigua para la disponibilidad.
- **Máquina de estados (regla 1)** queda declarada como enum (`pendiente, confirmado, cancelado, completado, ausente`) y tabla de historial; **quién puede ejecutar cada transición se implementa y testea en la Fase 4** (packages/core + API). El modelo ya deja el soporte: historial con actor y motivo.

## 3. La restricción de exclusión (regla 2) — cómo quedó

En `prisma/migrations/20261210000000_init/migration.sql`:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE OR REPLACE FUNCTION "appointment_occupied_range"(
  "starts_at" timestamptz,
  "ends_at" timestamptz,
  "buffer_after_minutes" integer
) RETURNS tstzrange
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT tstzrange($1, $2 + ($3 * INTERVAL '1 minute'), '[)');
$$;

ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_overlap"
  EXCLUDE USING gist (
    "professional_id" WITH =,
    "appointment_occupied_range"("starts_at", "ends_at", "buffer_after_minutes") WITH &&
  ) WHERE ("status" <> 'cancelado');
```

Puntos que costaron una iteración real (no teoría):

1. La primera versión con `tstzrange(starts_at, ends_at + buffer * interval '1 minute', '[)')` inline **falló al aplicar** con `las funciones utilizadas en expresiones de índice deben estar marcadas IMMUTABLE`, porque `timestamptz + interval` es STABLE en PostgreSQL (un interval con días/meses depende de la zona horaria de la sesión).
2. La función envoltura se marca `IMMUTABLE` porque acá el intervalo es **solo minutos**: minutos son segundos absolutos (60 s), sin componentes de día/mes y por tanto sin DST posible. La inmutabilidad declarada es semánticamente correcta para ese uso acotado.
3. Semántica: intervalo semiabierto `[)` → pegado exacto permitido; el rango ocupado incluye el margen posterior (`buffer_after_minutes`), así un turno no puede empezar dentro del margen del anterior; `WHERE status <> 'cancelado'` → los cancelados nunca bloquean.
4. **Drift Prisma consciente:** ni la exclusión ni los `CHECK` manuales están en `schema.prisma`. La cabecera de la migración lo advierte: toda migración nueva se revisa contra ese SQL antes de correr `prisma migrate dev`.

## 4. Archivos entregados

| Archivo | Contenido |
|---|---|
| `packages/database/prisma/schema.prisma` | Modelo completo (15 tablas, 8 enums) con `@map` snake_case, `timestamptz` y relaciones con `onDelete` explícito |
| `packages/database/prisma/migrations/20261210000000_init/migration.sql` | SQL completo: extensión, enums, tablas, índices, checks, exclusión y semilla de `business_settings` |
| `packages/database/prisma/migrations/migration_lock.toml` | Provider para Prisma Migrate |
| `packages/database/scripts/verificar-fase2.sql` | Script transaccional (ROLLBACK) con las 7 verificaciones de §5 |
| `packages/database/package.json` | Dependencias fijadas por lockfile: `@prisma/client` y `prisma` resueltos a **6.19.3** |
| `packages/database/pnpm-lock.yaml` | Lockfile de la instalación ejecutada |

## 5. Cómo se probó (ejecutado en esta máquina)

Herramientas reales disponibles: Node 24.19.0, pnpm 12.28.0 vía Corepack (se activó sin instalar nada en el sistema) y un **PostgreSQL 19 local ya instalado** (servicio `postgresql-x64-19` en `C:\Program Files\PostgreSQL\19`). Docker **no** está instalado; no se usó.

Secuencia ejecutada:

1. `corepack pnpm install --allow-build=prisma --allow-build=@prisma/client --allow-build=@prisma/engines` en `packages/database` → Prisma 6.19.3 (el flag es necesario: pnpm 12 bloquea scripts de build por defecto).
2. `corepack pnpm exec prisma validate` → `The schema at prisma\schema.prisma is valid`.
3. Migración base generada con `prisma migrate diff --from-empty --to-schema-datamodel --script` y completada a mano (§3 + CHECKs).
4. Cluster PostgreSQL temporal en puerto 55432 (datos en `%TEMP%\kilo\turnos-pg-test`, borrado al terminar; **no se tocó la base instalada del usuario**).
5. `prisma migrate deploy` sobre base vacía → 1 migración aplicada, `migrate status`: up to date.
6. `scripts/verificar-fase2.sql` con `ON_ERROR_STOP=1` → **7/7 verificaciones OK**:
   - solape directo rechazado; turno dentro del margen posterior rechazado;
   - turno justo al vencer el margen aceptado (borde `[)`);
   - turno cancelado solapado aceptado (ignorado); mismo horario otro profesional aceptado;
   - recordatorio duplicado rechazado por la clave única; cliente con `password_hash` rechazado por CHECK de rol.
7. Cluster temporal detenido y eliminado.

Límites honestos de esta verificación:

- **Concurrencia real** (dos conexiones insertando el mismo rango a la vez) **no se ejecutó**: las pruebas fueron secuenciales contra la restricción. El mecanismo de exclusión es el que garantiza ese caso, y la prueba de carrera de punta a punta queda agendada en la Fase 4 (dos requests simultáneas a la API).
- Se probó en PostgreSQL **19** local; el `docker-compose.yml` de Fase 1 fija Postgres 16 para desarrollo/producción. Las funciones usadas (exclusión, `btree_gist`, `cardinality`) existen en PG16, pero la corrida sobre PG16 queda pendiente de hacerse con Docker/Podman o ajustando el compose a la versión instalada (decisión en Fase 7).
- `prisma generate` no se corrió (recién se usa cuando `apps/api` consuma el cliente, Fase 3).

Comandos para reproducir (con el Postgres del compose de Fase 1 ya levantado):

```powershell
cd packages\database
corepack pnpm install --allow-build=prisma --allow-build=@prisma/client --allow-build=@prisma/engines
$env:DATABASE_URL = "postgresql://turnos_dev:SU_PASSWORD@localhost:5432/turnos_taller"
corepack pnpm exec prisma migrate deploy
psql $env:DATABASE_URL -v ON_ERROR_STOP=1 -f scripts\verificar-fase2.sql
```

## 6. Herramientas: qué instalar (todo gratuito)

Estado verificado en esta máquina: Node 24.19.0 ✅ · npm 11.17.0 ✅ · pnpm vía Corepack ✅ (ya descargado al usarlo) · PostgreSQL 19 ✅ · **Git ❌ · Docker/Podman ❌**.

Recomendación, por prioridad:

1. **Git para Windows (gratuito, instalar).** Sin Git no hay control de versiones ni flujo con GitHub Actions. Es el único faltante bloqueante real.
2. **Docker Desktop O Podman Desktop + Podman (elegir uno, gratuito).** Recién hacen falta en la Fase 5 (Redis) y Fase 7 (compose productivo completo). Matices a verificar en el sitio oficial de cada uno antes de instalar:
   - Docker Desktop: licencia gratuita para uso personal; el uso comercial tiene condiciones según tamaño del negocio. Verificar la licencia vigente en docker.com.
   - Podman Desktop: open source y gratuito, sin licencia por puesto; `podman compose` delega en un proveedor externo (verificar el estado actual en su documentación).
   Para este proyecto (negocio chico, un desarrollador) cualquiera de los dos alcanza; Podman elimina toda duda de licencia.
3. **No hace falta nada más.** PostgreSQL ya está instalado (sirve para desarrollo; en producción irá en contenedor). Redis/Build tools se resuelven con el punto 2.

Opcionales gratuitos (no bloquean): DBeaver Community (explorar la DB a mano) y Bruno (probar la API en la Fase 3+). Se pueden sumar cuando la fase lo pida.

No se instaló nada en el sistema durante esta fase: lo único descargado fue pnpm vía Corepack y las dependencias npm locales de `packages/database`.

## 7. Criterios de aceptación

- [x] `schema.prisma` válido (`prisma validate` ejecutado).
- [x] Migración aplicada desde cero con `prisma migrate deploy` sobre PostgreSQL real.
- [x] Restricción de exclusión rechaza solapes y respeta margen/cancelados/profesional (7/7 en `verificar-fase2.sql`).
- [x] Clave única de recordatorios y CHECKs de rol verificados en DB.
- [x] Sin credenciales reales en ningún archivo (`DATABASE_URL` solo en comandos de ejemplo).

## 8. Pendientes

1. Prueba de concurrencia real de doble reserva → Fase 4 (enunciado: caso a probar explícito).
2. Semilla de datos de negocio (profesionales/servicios/horarios iniciales) → se decide con el usuario antes de Fase 6; no se inventaron datos.
3. Feriados con recurrencia anual: el MVP carga fechas concretas por año (`holidays.date` única).
4. Confirmar versión destino de PostgreSQL (16 del compose vs 19 instalado) → Fase 7.
5. Instalar Git (y elegir Docker/Podman) según §6.

### Resumen de decisiones y pendientes (cierre de fase)

- **Decidido:** 15 tablas con snapshots en turnos, `version` optimista, minutos locales para disponibilidad, clave única de recordatorios, CHECKs de rol coherentes con guest checkout, exclusión con función IMMUTABLE acotada a minutos.
- **Verificado ejecutando:** validate, migrate deploy y 7 pruebas SQL contra PostgreSQL 19 temporal (ya eliminado).
- **Pendiente:** concurrencia real (Fase 4), Git y runtime de contenedores gratuitos (§6), y tu aprobación para pasar a la Fase 3 (autenticación y permisos).

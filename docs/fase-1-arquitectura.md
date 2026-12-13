# Fase 1 — Arquitectura, estructura de carpetas y decisiones

> Estado: **pendiente de aprobación**. No se avanza a la Fase 2 hasta que se apruebe este documento.
> Idioma de interfaz y comunicaciones: español. Zona horaria del negocio: `America/Argentina/Buenos_Aires`.

## 1. Objetivo de esta fase

Dejar fijadas, antes de escribir código de negocio:

1. Qué se construye y qué queda fuera.
2. Qué piezas del stack prescrito se adoptan, cuáles se recortan y por qué.
3. La estructura de carpetas objetivo (monorepo) y qué responsabilidad tiene cada pieza.
4. Las decisiones transversales que condicionan todas las fases siguientes: guest checkout, fuente de verdad de recordatorios, uso de fechas, seguridad y despliegue.
5. Qué pasa con el código que ya existe en este workspace.

Esta fase **no** incluye: schema/migraciones (Fase 2), autenticación (Fase 3), turnos (Fase 4), recordatorios (Fase 5), frontend (Fase 6) ni despliegue productivo (Fase 7). Esas decisiones de diseño están anticipadas acá solo a nivel de arquitectura.

## 2. Valores por defecto adoptados

El usuario no respondió el cuestionario inicial y adoptó expresamente la recomendación de guest checkout. El resto se fijó con los valores por defecto del pedido. Si algo de esto está mal, se corrige ahora, **antes** de la Fase 2, porque cambiarlo después cuesta una migración:

| # | Supuesto adoptado | Consecuencia si es falso |
|---|---|---|
| V1 | Un negocio, 1 sucursal, hasta ~10 profesionales, ~200 turnos/día | Una sola sede simplifica disponibilidad, feriados y bloqueos. Multisucursal exigiría `branch_id` en casi todo. |
| V2 | Un turno = 1 cliente + 1 profesional + 1 servicio | La restricción de exclusión de PostgreSQL (Fase 2) es por profesional. Turnos grupales o multi-profesional la invalidan. |
| V3 | La duración (y precio) la define el servicio, igual para todos los profesionales | Si cada profesional tiene su duración, hay que agregar override por profesional en la Fase 2. |
| V4 | El cliente **no** crea una contraseña para reservar (guest checkout, ver §6) | Si se exigiera cuenta con contraseña, cambian auth, permisos y fricción de reserva. |
| V5 | Despliegue en un único VPS con Docker Compose, presupuesto bajo | Un solo host alcanza para este volumen; Redis/Postgres en contenedores con volumen. La Fase 7 define hosting concreto, TLS, backups y monitoreo. |
| V6 | Email transaccional en el MVP a través de un adaptador propio; proveedor concreto a verificar en la Fase 5 contra documentación/precio oficial | Ninguna librería ni proveedor queda cerrado en esta fase. El diseño de reintentos/incertidumbre (reglas 7–10) no depende del proveedor. |
| V7 | Sin pagos, sin lista de espera, sin multiempresa, sin WhatsApp en el MVP | WhatsApp queda preparado solo a nivel de consentimiento y canal en el modelo de recordatorios (Fase 2/5). |

## 3. Evaluación del código existente: no se reutiliza

En `C:\turnos-taller` ya había un prototipo (`backend/` Express + `frontend/` Vite). Fue revisado y **se descarta como base productiva**. Motivos comprobados en el código actual:

- `backend/schema.sql:17-18` guarda `date` y `time` separados, sin zona horaria: incumple la regla 3 desde el origen y hace imposible la restricción de exclusión por instantes.
- `backend/schema.sql:11-22` no tiene profesionales, servicios como entidad, duraciones, bloqueos ni versionado de turnos.
- `backend/package.json:12-24` y `frontend/package.json:12-21` usan Express/JavaScript y Vite, no el stack TypeScript prescrito (Next.js/NestJS/Prisma).
- Los recordatorios actuales son un cron polling (`node-cron` en `backend/package.json:20`) sin tabla de intentos, clave de idempotencia ni verificación de vigencia/versión: incumple las reglas 4–8.
- El envío por Gmail SMTP con app password (`backend/.env.example:6-10`, `README.md:22-28`) no ofrece webhooks ni garantías de entregabilidad adecuadas para producción.
- No hay evidencia de restricción anti-superposición en DB: dos reservas simultáneas pueden pisarse (caso a probar explícito del enunciado).

Decisión: el prototipo queda intacto en `backend/` y `frontend/` como referencia histórica. El sistema productivo nace en la estructura nueva (`apps/`, `packages/`). Borrar o archivar el prototipo requiere aprobación explícita recién cuando la Fase 2 esté aprobada; esta fase no borra nada.

## 4. Arquitectura del sistema

```mermaid
flowchart LR
    Cliente["Cliente / Staff<br/>(navegador)"] --> Web["apps/web<br/>Next.js + Tailwind + shadcn/ui"]
    Web -->|HTTPS REST + JSON| API["apps/api<br/>NestJS"]
    API --> PG[("PostgreSQL<br/>Prisma")]
    API -->|encola jobs| Redis[("Redis / BullMQ")]
    Redis --> Worker["apps/worker<br/>NestJS standalone"]
    Worker --> PG
    Worker -->|adapter| Mail["Proveedor de email<br/>(Fase 5)"]
    Worker -->|reconciliación periódica| PG
    API -.->|OpenAPI|| Docs["/docs OpenAPI<br/>(dev)"]
```

Principios que se derivan del diagrama:

1. **PostgreSQL es la única fuente de verdad.** Turnos, disponibilidad efectiva, recordatorios e intentos viven en tablas. Redis solo transporta jobs: si se pierde, la reconciliación (regla 8) reconstruye lo que falta desde Postgres. Nunca se deriva estado de negocio desde Redis.
2. **La API manda; el frontend no decide reglas.** Toda validación de permisos, disponibilidad, transiciones de estado y token se repite en el servidor (regla 12). El cliente web valida para UX, nunca como garantía.
3. **El worker no confía en el payload.** Antes de enviar un recordatorio re-lee el turno y el registro de recordatorio en Postgres y verifica vigencia y versión (regla 5).
4. **Un solo despliegue operativo.** Web, API y worker son tres procesos del mismo monorepo, levantados por Docker Compose en un VPS (V5). No hay microservicios ni k8s: para 200 turnos/día sería complejidad sin beneficio.
5. **Fechas:** todo instante persistido es `timestamptz` en UTC. La conversión a la zona del negocio ocurre solo en la capa de disponibilidad/horarios (regla 3), nunca dependiendo de la zona horaria del servidor.

## 5. Stack: qué queda, qué se recorta y por qué

| Pieza prescrita | Decisión | Justificación |
|---|---|---|
| TypeScript en todo | **Se adopta** | Único lenguaje en web, API, worker y packages compartidos. |
| Next.js (web) | **Se adopta** | Reserva pública mobile-first + panel staff en una misma app con rutas separadas. |
| NestJS + REST + OpenAPI | **Se adopta** | API separada del frontend: el worker comparte dominio sin depender de Next; OpenAPI sirve para pruebas (Supertest) y documentación interna. |
| PostgreSQL + Prisma | **Se adopta** | Postgres es obligatorio por la restricción de exclusión (regla 2) y `timestamptz`. Prisma para schema/migraciones/tipos; la migración de exclusión será SQL crudo versionado (Fase 2). |
| Redis + BullMQ | **Se adopta con alcance acotado** | Solo para jobs de recordatorios y reconciliación. Sin caché de negocio: nada crítico puede vivir solo ahí (regla 8). |
| Tailwind + shadcn/ui | **Se adopta** | Panel interno y reserva pública con componentes propios, sin design system a medida. |
| TanStack Query | **Se adopta** | Estado de servidor en web (agenda, disponibilidad); invalidación tras mutaciones de turnos. |
| React Hook Form + Zod | **Se adopta** | Formularios de staff y reserva pública. Los schemas Zod viven en `packages/contracts` y se revalidan en el servidor. |
| FullCalendar | **Se adopta condicionado a verificar licencia** | La agenda semanal/diaria multi-profesional puede requerir funciones premium (resource timeline). **Pendiente de verificar en la documentación/precio oficial antes de la Fase 6.** Si la licencia no conviene, la agenda se construye con componentes propios; la Fase 6 no debe asumir que FullCalendar alcanza. No se afirma ningún precio acá. |
| Vitest, Supertest, Playwright | **Se adopta** | Vitest: dominio puro (disponibilidad/transiciones) y worker. Supertest: API Nest. Playwright: flujo crítico de reserva pública y casos de seguridad. |
| Docker Compose + GitHub Actions | **Se adopta** | Compose para dev (esta fase: solo Postgres/Redis) y producción (Fase 7). Actions: lint/typecheck/tests/build en cada PR. |
| Turborepo / Nx | **Se descarta por ahora** | Para 3 apps + 4 packages alcanza con workspaces de pnpm y scripts raíz. Se reintroduce solo si los tiempos de CI lo justifican. |
| Generador de cliente API tipado desde OpenAPI | **Se difiere** | La web consumirá la API con `fetch` + tipos derivados de los schemas compartidos de `packages/contracts`. Si el contrato crece, se reevalúa codegen en la Fase 4. |
| Librería de fechas/huso horario concreta | **Se difiere a Fase 4** | La arquitectura exige una única capa de conversión negocio→UTC testeable; el nombre de la librería se elige y verifica contra la documentación oficial recién ahí. |
| Proveedor de email concreto | **Se difiere a Fase 5** | Se define el puerto/adapter y el comportamiento ante fallas e incertidumbre (reglas 7 y 10) sin cerrar proveedor, límites ni precios, que deben verificarse oficialmente. |

Advertencia de arquitectura (mala idea a evitar): meter la lógica de turnos/recordatorios **solo** en el frontend Next.js "porque ya es fullstack" y saltear NestJS/worker separado. Con recordatorios que deben sobrevivir reinicios, verificarse contra DB y reconciliarse, un proceso web con cron improvisado es exactamente el prototipo que se descartó en §3.

## 6. Decisión de producto: guest checkout con cuenta implícita

Fijada por el usuario ("perfecto adoptamos lo que me dijiste"):

1. El cliente elige profesional, servicio, fecha y horario, y **ve precio y duración antes de dar ningún dato**.
2. Al final se le pide únicamente **nombre, email y teléfono** (mínimo necesario para gestionar el turno y enviar recordatorios). No se le pide crear una contraseña.
3. La reserva se confirma de inmediato. En ese momento existe una cuenta cliente implícita identificada por su email normalizado.
4. Los accesos posteriores (ver/reprogramar/cancelar sus turnos, consentimiento de WhatsApp a futuro) se hacen con **link mágico** al email: token opaco, con vencimiento, guardado hasheado, de un solo uso (detalle en Fase 3). Poner contraseña pasa a ser opcional y posterior, nunca un requisito para reservar.
5. El staff (administrador, recepcionista, profesional) **sí** usa cuenta individual con credenciales, porque opera sobre datos de terceros y necesita auditoría por usuario (Fase 3).

Por qué no registro obligatorio: en la reserva móvil, obligar a inventar y confirmar una contraseña al final es fricción pura después de haber elegido todo; el cliente aún no recibió ningún valor por registrarse. Por qué no "sin ningún dato": sin email/teléfono no hay recordatorios, ni gestión por link, ni forma de resolver duplicados o suplantación básica (regla 12).

Protección antiabuso mínima (diseño Fase 3/4): rate limiting en endpoints públicos de reserva y autenticación, validación de formato en servidor, y ningún turno queda "bloqueado" por un intento abandonado (la reserva es atómica contra la restricción de exclusión).

## 7. Estructura de carpetas objetivo

Monorepo con workspaces pnpm (pnpm se activa vía Corepack; no está instalado globalmente en esta máquina — ver §10). El prototipo legacy convive sin tocar hasta que se apruebe su baja.

```text
turnos-taller/
  README.md                  # raíz: estado del proyecto (legacy hasta Fase 2)
  docs/
    fase-1-arquitectura.md   # este documento
  infra/
    docker-compose.yml       # dev: PostgreSQL + Redis (salud, volúmenes, puertos solo loopback)
  .env.example               # variables de ejemplo, sin secretos reales
  .gitignore
  apps/
    web/                     # Next.js (reserva publica + panel staff)
      src/
        app/                 # rutas App Router: / (publica), /panel, /mi-turno, /confirmar, /cancelar
        features/            # features por pantalla: reserva, agenda, clientes, servicios…
        lib/                 # cliente API, query-client, utilidades de UI
      e2e/                   # Playwright (Fase 6)
    api/                     # NestJS HTTP: auth, turnos, agenda, catalogos, webhooks
      src/
        modules/             # auth, clients, professionals, services, schedule, appointments, reminders, mail-webhooks
        common/              # pipes/guards/filtros transversales
    worker/                  # NestJS standalone: processors BullMQ + reconciliador
      src/
        processors/          # envio de recordatorios, reconciliacion
  packages/
    contracts/               # schemas Zod compartidos web/api/worker (DTOs, payloads de jobs, enums de estados)
    database/                # Prisma schema + migraciones SQL versionadas
      prisma/
        schema.prisma        # Fase 2
        migrations/          # Fase 2 (incluye SQL de exclusion)
    core/                    # dominio puro y testeable: disponibilidad, transiciones de estado, planificacion de recordatorios
    email/                   # puerto del proveedor + plantillas (adapter concreto en Fase 5)
  backend/                   # LEGACY: prototipo descartado (§3), no tocar
  frontend/                  # LEGACY: prototipo descartado (§3), no tocar
```

Responsabilidades por package (se crean vacíos con `.gitkeep` en esta fase; el código llega en su fase):

- `packages/contracts`: única definición de shapes enviables/recibibles (reglas 1 y 4 se apoyan acá: enums de estados y de recordatorios). Sin lógica de negocio ni acceso a datos.
- `packages/core`: lógica pura sin Nest ni HTTP — cálculo de disponibilidad según horario/duración/margen/bloqueos, tabla de transiciones permitidas por rol, planificación de recordatorios (48 h / 2 h configurables) y reglas de omisión por anticipación. Debe poder testearse con Vitest sin DB ni red. La conversión negocio↔UTC vive acá, detrás de funciones propias.
- `packages/database`: Prisma y migraciones. La restricción de exclusión se escribe como migración SQL explícita (regla 2); Prisma no la expresa, por eso las migraciones se versionan como SQL revisable.
- `packages/email`: interfaz `MailProvider` (enviar, verificar firma de webhook, interpretar eventos) + plantillas en español. La implementación concreta se elige en la Fase 5 con verificación oficial; el resto del sistema solo conoce la interfaz.
- `apps/api`: expone REST/OpenAPI, autentica staff, resuelve permisos por rol y por propiedad (regla 12), ejecuta las operaciones de negocio llamando a `core` + Prisma dentro de transacciones, y **encola** jobs: nunca envía emails inline en el request.
- `apps/worker`: consume BullMQ, ejecuta la máquina de estados de envío (reintentos con espera creciente, estado incierto ante resultado desconocido — regla 7) y corre la reconciliación contra Postgres (regla 8). Importa `core`, `contracts`, `database` y `email`; no expone HTTP.
- `apps/web`: solo presentación y consumo de API. Sin SQL, sin reglas de disponibilidad propias más allá de UX.

Módulos Nest previstos en `apps/api` (detalle en fases 3–5): `auth`, `clients`, `professionals`, `services`, `schedule` (horarios, feriados, bloqueos), `appointments` (turnos y disponibilidad), `reminders` (consulta/administración de registros) y `mail-webhooks`.

## 8. Decisiones transversales (resumen; detalle en cada fase)

| Tema | Decisión de Fase 1 | Fase que lo baja a código |
|---|---|---|
| Estados de turno | `pendiente, confirmado, cancelado, completado, ausente` con máquina de estados única en `core`; cada transición declara rol autorizado y se valida en servidor (regla 1) | Fase 2 (enum) + Fase 4 (transiciones) |
| Anti-superposición | Restricción de exclusión Postgres `btree_gist` + `tstzrange` con intervalos `[)`, ignorando cancelados; la aplicación además pre-valida disponibilidad, pero DB es la garantía final (regla 2) | Fase 2 |
| Fechas | Persistencia `timestamptz` UTC; cálculo en zona del negocio; prohibido depender del TZ del servidor/proceso (regla 3) | Fase 2 + 4 |
| Recordatorios | Tabla propia con clave única `(turno, versión_turno, canal, anticipación)`; envío solo tras re-verificar vigencia+versión; omisión si se reserva con menos anticipación que el recordatorio; reintentos con backoff; resultado desconocido ⇒ `incierto`, sin reenvío ciego; reconciliador contra Postgres (reglas 4–8) | Fase 2 (modelo) + Fase 5 (worker) |
| Links de acción | Token con vencimiento, hasheado en DB; `GET` nunca muta: la acción exige botón/`POST` explícito (regla 9) | Fase 3 + 4 |
| Webhooks | Verificación de firma del proveedor e idempotencia ante eventos repetidos/fuera de orden (regla 10) | Fase 5 |
| WhatsApp | Fuera del MVP; desde el modelo queda consentimiento del cliente y canal, y ninguna plantilla se envía sin aprobación (regla 11) | Fase 2 (consentimiento) + etapa 2 |
| Permisos/privacidad | Staff: cuentas individuales por rol. Cliente: ve/gestiona solo lo suyo (email implícito + link mágico o link de gestión por turno). Validación siempre en servidor (regla 12) | Fase 3 |
| Configuración | Un `.env` por entorno validado al arrancar (Zod); secretos solo por variables de entorno, nunca en repo | Fase 3 (api/worker) y Fase 7 |

## 9. Estrategia de pruebas por fase (no al final)

| Fase | Tipo | Qué cubre |
|---|---|---|
| 1 | Verificación manual | `docker compose config` válido; esta doc revisada contra §§2–3 |
| 2 | Integración contra Postgres real | Restricción de exclusión: dos INSERT solapados concurrentes, uno debe fallar |
| 3 | Supertest + unitarios | Permisos por rol/propiedad, tokens vencidos/reusados, link mágico |
| 4 | Vitest (dominio) + Supertest | Disponibilidad con márgenes/bloqueos/feriados; carrera de doble reserva; reprogramación con recordatorios pendientes |
| 5 | Vitest + integración | Reintentos/backoff, estado `incierto`, omisión por anticipación, reconciliación con Redis vacío, webhooks duplicados |
| 6 | Playwright | Reserva pública mobile guest checkout de punta a punta; intento de operar turno ajeno |
| 7 | Smoke en entorno destino | Healthchecks, restore de backup, alerta de worker caído |

Casos críticos transversales (del enunciado): doble reserva simultánea, reprogramación con recordatorios pendientes, reinicio del worker a mitad de envío, falla del proveedor de email, y cliente intentando ver/cancelar turno ajeno. Cada uno tiene su fase asignada arriba.

## 10. Comandos y verificación de esta fase

En esta máquina se constató: Node `v24.19.0` y npm `11.17.0` presentes; `docker`, `pnpm` y `git` **no** están en el PATH (PowerShell devolvió error por comando no reconocido). Por lo tanto:

- `docker compose config` **no pudo ejecutarse acá**: el `infra/docker-compose.yml` se entrega sin ejecutar. Antes de la aprobación se recomienda correrlo en una máquina con Docker (`docker compose -f infra/docker-compose.yml config`) o instalar Docker Desktop.
- pnpm se activará vía Corepack recién al scaffold de apps (Fase 2/3), con versión fijada en el `package.json` raíz que se cree ahí. No se declara ninguna versión en esta fase.
- No hay tests automatizados en la Fase 1 por diseño (§9): lo verificable es la revisión de esta arquitectura y la validez sintáctica del compose.

Comandos para quien tenga Docker:

```powershell
Copy-Item .env.example .env   # completar POSTGRES_PASSWORD local (sin secretos reales)
docker compose -f infra/docker-compose.yml up -d
docker compose -f infra/docker-compose.yml ps   # postgres/redis en healthy
```

## 11. Criterios de aceptación de la Fase 1

- [ ] Este documento describe objetivo, decisiones, estructura de carpetas, archivos entregados, comandos, forma de probarlo y pendientes.
- [ ] Existe `infra/docker-compose.yml` completo para su alcance (Postgres + Redis con healthchecks y volúmenes; puertos atados a loopback).
- [ ] Existe `.env.example` raíz sin credenciales reales.
- [ ] La estructura `apps/` + `packages/` existe en disco con `.gitkeep`, sin código de negocio anticipado.
- [ ] El prototipo legacy queda explícitamente descartado como base, con motivos verificables (§3), y sin haber sido modificado.
- [ ] Guest checkout fijado como decisión de producto (§6) y reflejado en auth/permisos futuros.
- [ ] Verificaciones pendientes declaradas como tales (FullCalendar, proveedor de email, versión de pnpm, Docker no disponible en esta máquina) en lugar de afirmarlas.

## 12. Pendientes y puertas de aprobación

1. **Aprobación del usuario** sobre: supuestos V1–V7, descarte del prototipo, estructura monorepo y recortes de stack (§5). Sin esta aprobación no se inicia la Fase 2.
2. **FullCalendar**: verificar licencia/funciones premium para agenda multi-profesional en documentación oficial (decide Fase 6).
3. **Proveedor de email**: verificar API, webhooks/firmas, límites y precios oficiales (decide Fase 5).
4. **Docker/pnpm en esta máquina**: instalar o aceptar validación del compose en otro entorno antes de la Fase 2.
5. **Baja del legacy**: decidir cuándo se archiva/borra `backend/` + `frontend/` (sugerencia: junto con la aprobación de la Fase 2).

### Resumen de decisiones y pendientes (cierre de fase)

- **Decidido:** monorepo pnpm con `apps/web` (Next.js), `apps/api` + `apps/worker` (NestJS), `packages/{contracts,database,core,email}`; Postgres como fuente de verdad y Redis descartable; guest checkout con link mágico; prototipo legacy descartado como base.
- **Recortado:** Turborepo/Nx y codegen de cliente API, por exceso para este tamaño.
- **Condicionado:** FullCalendar sujeto a verificar licencia premium.
- **Pendiente:** aprobación de V1–V7, proveedor de email, versiones/librerías puntuales de fases siguientes, y validación de Docker Compose en una máquina con Docker.

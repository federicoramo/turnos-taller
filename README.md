# Turnos SaaS — Sistema Multi-Tenant de Gestión de Citas

Monorepo con pnpm workspaces. Stack: **NestJS (API)** + **BullMQ (Worker)** + **React/Vite (Frontend)** + **PostgreSQL 16** + **Redis 7**.

## Arquitectura

```
turnos-taller/
├── apps/
│   ├── api/           # NestJS REST API (puerto 3000)
│   └── worker/        # BullMQ queues: reminders + reconciliation
├── packages/
│   ├── core/          # Lógica de dominio pura (timezone, availability, transitions, reminders)
│   ├── contracts/     # Tipos TypeScript + Zod schemas compartidos
│   ├── database/      # Prisma Client + migraciones SQL
│   └── email/         # MailProvider interface + DevNullMailer + ResendMailProvider
├── frontend/          # React 19 + Vite + FullCalendar + React Router
├── infra/             # Docker Compose, Dockerfiles, nginx, CI/CD
└── docs/              # Documentación por fase
```

## Inicio Rápido (Desarrollo)

### Prerrequisitos
- Node.js 20+
- pnpm 12+ (`npm install -g pnpm`)
- PostgreSQL 16 (puerto 55433 para tests, 5432 para Docker)
- Redis 7 (puerto 6379)

### 1. Instalar dependencias
```bash
pnpm install
```

### 2. Base de datos de desarrollo
```bash
# Opción A: PostgreSQL local en puerto 55433 (tests)
# Crear DB turnos_taller, usuario postgres/postgres

# Opción B: Docker Compose (requiere Docker)
cd infra
cp .env.example .env
docker compose up -d postgres redis
```

### 3. Migraciones
```bash
pnpm --filter @turnos/database prisma migrate deploy
```

### 4. Variables de entorno API
```bash
# apps/api/.env
DATABASE_URL=postgresql://postgres:postgres@localhost:55433/turnos_taller
NODE_ENV=development
PORT=3000
WEB_BASE_URL=http://localhost:3000
SESSION_COOKIE_NAME=turnos_session
SESSION_TTL_DAYS=7
MAGIC_LINK_TTL_MINUTES=15
BUSINESS_TIMEZONE=America/Argentina/Buenos_Aires
REDIS_URL=redis://localhost:6379
```

### 5. Ejecutar todo (3 terminales)

**Terminal 1 — API:**
```bash
pnpm --filter @turnos/api start:dev
# → http://localhost:3000
# → Swagger: http://localhost:3000/docs
```

**Terminal 2 — Worker (requiere Redis):**
```bash
pnpm --filter @turnos/worker start:dev
```

**Terminal 3 — Frontend:**
```bash
cd frontend
cp .env.example .env  # VITE_API_URL=http://localhost:3000/api
npm run dev
# → http://localhost:5173
```

## Testing

```bash
# Todos los tests
pnpm test

# Por paquete
pnpm --filter @turnos/core test        # 26 tests (dominio)
pnpm --filter @turnos/api test         # 25 tests (integración API)
pnpm --filter @turnos/worker test      # 7 tests (worker + colas)

# Typecheck + Build
pnpm typecheck
pnpm build
```

## Flujo de Autenticación

| Rol | Método | Sesión |
|-----|--------|--------|
| **Staff** (admin/recepcionista/profesional) | Email + password (scrypt) | Cookie `turnos_session` (HttpOnly, 7 días) |
| **Cliente** (cuenta implícita) | Magic link (email) → token `gestion_turno` | Cookie + token en URL `/mis-turnos?t=...` |

## Documentación por Fase

| Fase | Descripción | Documento |
|------|-------------|-----------|
| 1 | Infraestructura + Prisma schema | `docs/fase-1-infra.md` |
| 2 | Modelo de datos + migraciones | `docs/fase-2-modelo.md` |
| 3 | Auth (staff + magic link + tokens) | `docs/fase-3-auth.md` |
| 4 | Dominio + API Citas (CRUD + acciones + validaciones) | `docs/fase-4-appointments.md` |
| 5 | Worker (BullMQ reminders + reconciliation + mail webhook) | `docs/fase-5-worker.md` |
| 6 | Frontend (React + FullCalendar + panels) | `docs/fase-6-frontend.md` |
| 7 | Docker + CI/CD + Producción | `infra/` |

## Despliegue Producción (Docker)

```bash
cd infra
cp .env.prod.example .env.prod
# Editar .env.prod con valores REALES y SEGUROS

docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Servicios:
- **web** (nginx): puerto 80 → sirve frontend + proxy `/api` a API
- **api**: puerto 3000 (interno)
- **worker**: background jobs
- **postgres**: puerto 5432 (interno)
- **redis**: puerto 6379 (interno)

## CI/CD (GitHub Actions)

Workflow en `.github/workflows/ci.yml`:
1. **Lint & Typecheck** — oxlint + tsc
2. **Test Core** — dominio puro (sin DB)
3. **Test API** — integración con PostgreSQL service
4. **Test Worker** — integración con PostgreSQL + Redis services
5. **Build** — todos los paquetes
6. **Docker** — build imágenes (solo push a main)

## Variables de Entorno Críticas

| Variable | Descripción | Ejemplo |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://user:pass@host:5432/db` |
| `REDIS_URL` | Redis connection string | `redis://host:6379` |
| `SESSION_SECRET` | Firma cookies (mín 32 chars) | `openssl rand -base64 48` |
| `RESEND_API_KEY` | Email provider (producción) | `re_xxx` |
| `WEB_BASE_URL` | Origen frontend para CORS/cookies | `https://tu-dominio.com` |

## Licencia FullCalendar

Paquetes usados (MIT, uso comercial gratuito):
- `@fullcalendar/daygrid@6.1.22`
- `@fullcalendar/timegrid@6.1.22`
- `@fullcalendar/interaction@6.1.22`
- `@fullcalendar/react@7.1.5` (wrapper MIT)

No se usan features *premium* (scheduler, timeline, multiday).

## Próximos Pasos

- [ ] E2E tests con Playwright
- [ ] Observabilidad (logs estructurados, métricas, healthchecks)
- [ ] Rate limiting avanzado (Redis-backed)
- [ ] Backup/restore automatizado PostgreSQL
- [ ] Multi-tenancy real (schema por tenant o row-level security)
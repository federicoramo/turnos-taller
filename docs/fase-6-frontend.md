# Fase 6 — Frontend Panel + Admin (React + Vite + FullCalendar)

## Resumen

Implementación del frontend del sistema de turnos multi-tenant como SPA React (Vite) con:
- Public booking flow (guest checkout → magic link → cuenta implícita)
- Client portal (ver/cancelar/reprogramar citas propias vía token de gestión)
- Staff dashboard (agenda FullCalendar, CRUD citas/servicios/profesionales/horarios)
- Admin settings (configuración del negocio, feriados, bloques, usuarios staff)

## Stack

- React 19 + Vite 8
- React Router 7 (SPA routing)
- FullCalendar 6/7 (daygrid, timegrid, interaction)
- date-fns v4 (timezone-aware formatting con `America/Argentina/Buenos_Aires`)
- Axios (API client con interceptores para auth)
- oxlint (lint rápido)

## Estructura

```
frontend/
├── src/
│   ├── api.js                 # Cliente Axios + helpers por recurso
│   ├── AuthContext.jsx        # Auth state (staff cookie + client token)
│   ├── main.jsx               # Entry point, providers, router
│   ├── App.jsx                # Rutas públicas/protegidas
│   ├── pages/
│   │   ├── PublicPage.jsx     # Paso 1: servicio/profesional/fecha → slots → datos cliente
│   │   ├── MagicLinkPage.jsx  # Paso 2: consumo magic link → sesión cliente
│   │   ├── ClientAppointmentsPage.jsx  # Portal cliente (token en URL)
│   │   ├── StaffLoginPage.jsx # Login email/password (staff)
│   │   ├── StaffDashboardPage.jsx      # Agenda FullCalendar + modales
│   │   └── AdminSettingsPage.jsx       # Config negocio, feriados, bloques, usuarios
│   ├── components/
│   │   ├── BookingModal.jsx   # Modal confirmación reserva pública
│   │   └── AppointmentModal.jsx # Modal CRUD citas (staff)
│   └── styles.css             # Tailwind-like utilities + FullCalendar overrides
├── index.html
├── vite.config.js
├── .env                       # VITE_API_URL=http://localhost:3000/api
└── package.json
```

## Flujo de Autenticación

### Staff (recepcionista/profesional/admin)
- Login: `POST /auth/staff/login` → cookie `turnos_session` (HttpOnly, SameSite=Lax)
- Guards: `SessionGuard` + `RolesGuard` en backend
- Frontend: `AuthContext` expone `staffUser`, `login()`, `logout()`

### Cliente (cuenta implícita tras guest checkout)
- Magic link request: `POST /auth/magic-link/request`
- Consumo: `POST /auth/magic-link/consume` → cookie `turnos_session` + `clientUser`
- Gestión de turnos propios: token `gestion_turno` en URL `/mis-turnos?t=...`
- El token valida `appointmentId + version` y expira tras uso único

## Páginas Principales

### PublicPage (`/`)
1. Selector de servicio → profesional → fecha (7 días)
2. `GET /appointments/availability` devuelve slots libres (respeta buffer, feriados, bloques)
3. Click slot → modal confirmación → `POST /appointments/public` (guest checkout)
4. Respuesta: `magicLinkToken` → redirect `/magic-link?token=...`

### MagicLinkPage (`/magic-link`)
- Consume token → crea sesión cliente → redirect `/mis-turnos?t=<gestion_token>`

### ClientAppointmentsPage (`/mis-turnos`)
- Lee `t` de query string → `GET /appointments?token=...` (agenda cliente)
- Acciones: cancelar, reprogramar (validan lead time 24h, versión optimista)
- `POST /appointments/:id/actions` con `{ action, token, version }`

### StaffDashboardPage (`/staff`)
- FullCalendar `timeGridWeek` / `dayGridMonth` / `listWeek`
- Event sources: `GET /appointments` (filtros fecha, profesional, estado)
- Click evento → `AppointmentModal` (ver detalle, confirmar, cancelar, completar, marcar ausente, reprogramar)
- Click slot vacío → `AppointmentModal` (crear cita staff)
- Toolbar: hoy, prev/next, cambio vista, filtro profesional

### AdminSettingsPage (`/admin`)
Tabs:
- **Negocio**: `GET/PATCH /business-settings` (nombre, timezone, buffer, lead time, recordatorios)
- **Servicios**: CRUD `GET/POST/PATCH/DELETE /services`
- **Profesionales**: CRUD `GET/POST/PATCH/DELETE /professionals` + disponibilidad semanal (`GET/POST /professionals/availability`)
- **Feriados**: CRUD `GET/POST/DELETE /holidays`
- **Bloques**: CRUD `GET/POST/DELETE /time-blocks` (por profesional, rango fecha)
- **Usuarios Staff**: CRUD `GET/POST/PATCH/DELETE /staff/users` (solo admin)

## API Client (`src/api.js`)

```js
// Base
api.get('/health')

// Auth
auth.staffLogin({ email, password })
auth.requestMagicLink({ email })
auth.consumeMagicLink({ token })
auth.logout()
auth.me()

// Public booking
publicBooking.getAvailability({ serviceId, professionalId?, date, days? })
publicBooking.create({ serviceId, professionalId, startsAt, clientName, clientEmail, clientPhone })

// Appointments (staff)
appointments.list({ from, to, professionalId?, status? })
appointments.create({ serviceId, professionalId, clientId, startsAt, notes? })
appointments.get(id)
appointments.patch(id, { startsAt?, endsAt?, professionalId?, notes? })
appointments.delete(id)
appointments.action(id, { action, version, token? })

// Agenda cliente (token gestión)
clientAppointments.list(token)
clientAppointments.action(token, { action, version })

// Servicios
services.list()
services.create({ name, description, durationMinutes, priceCents })
services.update(id, data)
services.delete(id)

// Profesionales
professionals.list()
professionals.create({ fullName, email?, phone?, active?, sortOrder? })
professionals.update(id, data)
professionals.delete(id)
professionals.getAvailability(professionalId)
professionals.setAvailability(professionalId, { weekday, startMinute, endMinute }[])

// Config negocio
businessSettings.get()
businessSettings.update({ name, timezone, bufferMinutes, cancellationLeadMinutes, reminderLeadMinutes[] })

// Feriados
holidays.list()
holidays.create({ date, name })
holidays.delete(id)

// Bloques
timeBlocks.list({ professionalId?, from?, to? })
timeBlocks.create({ professionalId, startsAt, endsAt, reason? })
timeBlocks.delete(id)

// Usuarios staff (solo admin)
staffUsers.list()
staffUsers.create({ email, password, role, professionalId? })
staffUsers.update(id, { email?, password?, role?, professionalId?, isActive? })
staffUsers.delete(id)
```

## FullCalendar — Licencia

**Versiones usadas:**
- `@fullcalendar/daygrid`: 6.1.22 (MIT)
- `@fullcalendar/timegrid`: 6.1.22 (MIT)
- `@fullcalendar/interaction`: 6.1.22 (MIT)
- `@fullcalendar/react`: 7.1.5 (MIT wrapper)

**Licencia:** Los paquetes core (`daygrid`, `timegrid`, `interaction`, `react`) son **MIT** desde FullCalendar v6. Las funcionalidades *premium* (resource timeline, scheduler, multiday events, etc.) requieren licencia comercial, pero **no se usan en este proyecto**. Solo se usan vistas estándar: `dayGridMonth`, `timeGridWeek`, `listWeek` y `interaction` para click/drag.

✅ Compatible uso comercial sin costo.

## Variables de Entorno

```bash
# frontend/.env
VITE_API_URL=http://localhost:3000/api
```

## Scripts

```bash
cd frontend
npm run dev      # Dev server (puerto 5173)
npm run build    # Build producción (dist/)
npm run lint     # oxlint
npm run preview  # Preview build
```

## Integración con Backend

| Componente | Puerto | Comando |
|------------|--------|---------|
| API (NestJS) | 3000 | `pnpm --filter @turnos/api start:dev` |
| Worker (BullMQ) | - | `pnpm --filter @turnos/worker start:dev` (requiere Redis 6379) |
| Frontend (Vite) | 5173 | `cd frontend && npm run dev` |

**Prerrequisitos:**
- PostgreSQL en `localhost:55433` (DB `turnos_taller`, usuario `postgres`/`postgres`)
- Redis en `localhost:6379` (para Worker)

## Testing

- Core (dominio): `pnpm --filter @turnos/core test` — 26 tests ✓
- API (integración): `pnpm --filter @turnos/api test` — 25 tests ✓
- Worker (unit + integración): `pnpm --filter @turnos/worker test` — 7 tests ✓
- Typecheck: `pnpm typecheck` ✓
- Build: `pnpm build` ✓

## Próximos Pasos (Fase 7)

1. Docker Compose completo (API + Worker + Frontend + Postgres + Redis)
2. CI/CD (GitHub Actions: lint, typecheck, test, build)
3. Producción: variables secretas, HTTPS, dominio, email real (Resend)
4. Observabilidad: logs estructurados, métricas, healthchecks
5. E2E tests (Playwright) para flujos críticos
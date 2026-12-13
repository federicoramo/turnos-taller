-- Migración inicial — Sistema de turnos (Fase 2)
-- Base generada desde packages/database/prisma/schema.prisma
-- (prisma migrate diff --from-empty, Prisma 6.19.3) y completada a mano con:
--   * extensión btree_gist
--   * CHECK de integridad que Prisma no expresa
--   * restricción de exclusión anti-superposición (regla 2)
--   * fila única de configuración del negocio
-- OJO (drift de Prisma): la restricción de exclusión y los CHECK manuales no
-- están en schema.prisma. No correr `prisma migrate dev` generando migraciones
-- que los pisen sin revisar este archivo; toda migración nueva se revisa contra él.
CREATE EXTENSION IF NOT EXISTS btree_gist;


-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('administrador', 'recepcionista', 'profesional', 'cliente');

-- CreateEnum
CREATE TYPE "Weekday" AS ENUM ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('pendiente', 'confirmado', 'cancelado', 'completado', 'ausente');

-- CreateEnum
CREATE TYPE "AppointmentSource" AS ENUM ('publica', 'staff');

-- CreateEnum
CREATE TYPE "ReminderChannel" AS ENUM ('email', 'whatsapp');

-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('pendiente', 'enviando', 'enviado', 'fallido', 'omitido', 'incierto', 'cancelado');

-- CreateEnum
CREATE TYPE "ReminderAttemptOutcome" AS ENUM ('enviado', 'fallido', 'incierto');

-- CreateEnum
CREATE TYPE "AuthTokenPurpose" AS ENUM ('magic_login', 'sesion', 'gestion_turno');

-- CreateTable
CREATE TABLE "business_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "name" VARCHAR(160) NOT NULL DEFAULT 'Negocio',
    "timezone" VARCHAR(80) NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
    "buffer_minutes" INTEGER NOT NULL DEFAULT 0,
    "reminder_lead_minutes" INTEGER[] DEFAULT ARRAY[2880, 120]::INTEGER[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "business_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "password_hash" TEXT,
    "role" "Role" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMPTZ(6),
    "client_id" UUID,
    "professional_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" UUID NOT NULL,
    "full_name" VARCHAR(160) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "phone" VARCHAR(40) NOT NULL,
    "whatsapp_opt_in" BOOLEAN NOT NULL DEFAULT false,
    "whatsapp_opted_in_at" TIMESTAMPTZ(6),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "professionals" (
    "id" UUID NOT NULL,
    "full_name" VARCHAR(160) NOT NULL,
    "email" VARCHAR(320),
    "phone" VARCHAR(40),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "professionals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services" (
    "id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "duration_minutes" INTEGER NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'ARS',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "professional_services" (
    "professional_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "professional_services_pkey" PRIMARY KEY ("professional_id","service_id")
);

-- CreateTable
CREATE TABLE "weekly_availabilities" (
    "id" UUID NOT NULL,
    "professional_id" UUID NOT NULL,
    "weekday" "Weekday" NOT NULL,
    "start_minute" INTEGER NOT NULL,
    "end_minute" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "weekly_availabilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "time_blocks" (
    "id" UUID NOT NULL,
    "professional_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "reason" VARCHAR(240),
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "time_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "professional_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "source" "AppointmentSource" NOT NULL DEFAULT 'staff',
    "status" "AppointmentStatus" NOT NULL DEFAULT 'pendiente',
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "buffer_after_minutes" INTEGER NOT NULL DEFAULT 0,
    "price_cents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'ARS',
    "version" INTEGER NOT NULL DEFAULT 1,
    "notes" TEXT,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_status_history" (
    "id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "from_status" "AppointmentStatus",
    "to_status" "AppointmentStatus" NOT NULL,
    "changed_by_user_id" UUID,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminders" (
    "id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "appointment_version" INTEGER NOT NULL,
    "channel" "ReminderChannel" NOT NULL DEFAULT 'email',
    "lead_minutes" INTEGER NOT NULL,
    "scheduled_for" TIMESTAMPTZ(6) NOT NULL,
    "status" "ReminderStatus" NOT NULL DEFAULT 'pendiente',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6),
    "provider_message_id" VARCHAR(240),
    "sent_at" TIMESTAMPTZ(6),
    "omission_reason" VARCHAR(240),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "reminders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminder_attempts" (
    "id" UUID NOT NULL,
    "reminder_id" UUID NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "outcome" "ReminderAttemptOutcome",
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),
    "provider_message_id" VARCHAR(240),
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminder_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "appointment_id" UUID,
    "purpose" "AuthTokenPurpose" NOT NULL,
    "appointment_version" INTEGER,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mail_webhook_events" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(60) NOT NULL,
    "external_event_id" VARCHAR(240) NOT NULL,
    "event_type" VARCHAR(120) NOT NULL,
    "payload" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),
    "processing_error" TEXT,

    CONSTRAINT "mail_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_client_id_key" ON "users"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_professional_id_key" ON "users"("professional_id");

-- CreateIndex
CREATE UNIQUE INDEX "clients_email_key" ON "clients"("email");

-- CreateIndex
CREATE UNIQUE INDEX "professionals_email_key" ON "professionals"("email");

-- CreateIndex
CREATE UNIQUE INDEX "services_name_key" ON "services"("name");

-- CreateIndex
CREATE INDEX "weekly_availabilities_professional_id_weekday_idx" ON "weekly_availabilities"("professional_id", "weekday");

-- CreateIndex
CREATE UNIQUE INDEX "weekly_availabilities_professional_id_weekday_start_minute_key" ON "weekly_availabilities"("professional_id", "weekday", "start_minute");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_date_key" ON "holidays"("date");

-- CreateIndex
CREATE INDEX "time_blocks_professional_id_starts_at_ends_at_idx" ON "time_blocks"("professional_id", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "appointments_professional_id_starts_at_idx" ON "appointments"("professional_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointments_client_id_starts_at_idx" ON "appointments"("client_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointments_status_starts_at_idx" ON "appointments"("status", "starts_at");

-- CreateIndex
CREATE INDEX "appointment_status_history_appointment_id_created_at_idx" ON "appointment_status_history"("appointment_id", "created_at");

-- CreateIndex
CREATE INDEX "reminders_status_scheduled_for_idx" ON "reminders"("status", "scheduled_for");

-- CreateIndex
CREATE INDEX "reminders_status_next_attempt_at_idx" ON "reminders"("status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "reminders_appointment_id_appointment_version_channel_lead_m_key" ON "reminders"("appointment_id", "appointment_version", "channel", "lead_minutes");

-- CreateIndex
CREATE UNIQUE INDEX "reminder_attempts_reminder_id_attempt_number_key" ON "reminder_attempts"("reminder_id", "attempt_number");

-- CreateIndex
CREATE UNIQUE INDEX "auth_tokens_token_hash_key" ON "auth_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "auth_tokens_user_id_expires_at_idx" ON "auth_tokens"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "auth_tokens_appointment_id_expires_at_idx" ON "auth_tokens"("appointment_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "mail_webhook_events_provider_external_event_id_key" ON "mail_webhook_events"("provider", "external_event_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_professional_id_fkey" FOREIGN KEY ("professional_id") REFERENCES "professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "professional_services" ADD CONSTRAINT "professional_services_professional_id_fkey" FOREIGN KEY ("professional_id") REFERENCES "professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "professional_services" ADD CONSTRAINT "professional_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "weekly_availabilities" ADD CONSTRAINT "weekly_availabilities_professional_id_fkey" FOREIGN KEY ("professional_id") REFERENCES "professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_blocks" ADD CONSTRAINT "time_blocks_professional_id_fkey" FOREIGN KEY ("professional_id") REFERENCES "professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_blocks" ADD CONSTRAINT "time_blocks_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_professional_id_fkey" FOREIGN KEY ("professional_id") REFERENCES "professionals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_status_history" ADD CONSTRAINT "appointment_status_history_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_status_history" ADD CONSTRAINT "appointment_status_history_changed_by_user_id_fkey" FOREIGN KEY ("changed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_attempts" ADD CONSTRAINT "reminder_attempts_reminder_id_fkey" FOREIGN KEY ("reminder_id") REFERENCES "reminders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- ======================================================================
-- Constraints manuales (Fase 2) — Prisma no los expresa en schema.prisma
-- ======================================================================

-- Servicios: duración positiva, precio no negativo (centavos).
ALTER TABLE "services" ADD CONSTRAINT "services_duration_positive_chk"
  CHECK ("duration_minutes" > 0);
ALTER TABLE "services" ADD CONSTRAINT "services_price_nonneg_chk"
  CHECK ("price_cents" >= 0);

-- Disponibilidad semanal: minutos desde medianoche local del negocio, 0..1440.
ALTER TABLE "weekly_availabilities" ADD CONSTRAINT "weekly_availabilities_range_chk"
  CHECK ("start_minute" >= 0 AND "end_minute" <= 1440 AND "end_minute" > "start_minute");

-- Bloqueos: rango válido.
ALTER TABLE "time_blocks" ADD CONSTRAINT "time_blocks_range_chk"
  CHECK ("ends_at" > "starts_at");

-- Turnos: rango válido, duración/precio/version coherentes.
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_range_chk"
  CHECK ("ends_at" > "starts_at");
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_duration_positive_chk"
  CHECK ("duration_minutes" > 0);
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_price_nonneg_chk"
  CHECK ("price_cents" >= 0);
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_buffer_nonneg_chk"
  CHECK ("buffer_after_minutes" >= 0);
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_version_positive_chk"
  CHECK ("version" >= 1);

-- ----------------------------------------------------------------------
-- REGLA 2 — Anti-superposición en la base de datos.
-- Un profesional no puede tener dos turnos vigentes solapados.
-- Intervalos semiabiertos [inicio, fin): un turno que empieza exactamente
-- cuando termina otro NO se solapa. El rango ocupado incluye el margen
-- posterior al turno (buffer_after_minutes): el turno siguiente no puede
-- empezar hasta que termina el margen del anterior.
-- Los turnos cancelados se ignoran (WHERE), así nunca bloquean disponibilidad.
-- Esto es la garantía final: aunque dos requests reserven a la vez, Postgres
-- acepta una sola (la otra recibe error de exclusión).
-- ----------------------------------------------------------------------
-- La expresión con `timestamptz + interval` no es IMMUTABLE para Postgres
-- (un interval con días/meses sí depende de la zona horaria). Acá el
-- intervalo es solo de minutos = segundos absolutos, sin DST posible,
-- así que la función envoltura se marca IMMUTABLE de forma fundamentada.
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

-- Recordatorios: versión/anticipación coherentes; clave única ya creada por
-- Prisma: (appointment_id, appointment_version, channel, lead_minutes) — regla 4.
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_version_positive_chk"
  CHECK ("appointment_version" >= 1);
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_lead_positive_chk"
  CHECK ("lead_minutes" > 0);
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_attempts_nonneg_chk"
  CHECK ("attempts" >= 0);
ALTER TABLE "reminder_attempts" ADD CONSTRAINT "reminder_attempts_number_chk"
  CHECK ("attempt_number" >= 1);
ALTER TABLE "reminder_attempts" ADD CONSTRAINT "reminder_attempts_finished_chk"
  CHECK ("outcome" IS NULL OR "finished_at" IS NOT NULL);

-- Usuarios: el rol determina el vínculo y la credencial (Fases 1 §6 y 3).
--  - cliente: cuenta implícita, sin contraseña (acceso por link mágico).
--  - profesional: vinculado a exactly un Professional, con contraseña.
--  - administrador/recepcionista: sin vínculo, con contraseña.
ALTER TABLE "users" ADD CONSTRAINT "users_role_scope_chk" CHECK (
  (("role" = 'cliente') AND ("client_id" IS NOT NULL) AND ("professional_id" IS NULL) AND ("password_hash" IS NULL))
  OR (("role" = 'profesional') AND ("professional_id" IS NOT NULL) AND ("client_id" IS NULL) AND ("password_hash" IS NOT NULL))
  OR (("role" IN ('administrador', 'recepcionista')) AND ("client_id" IS NULL) AND ("professional_id" IS NULL) AND ("password_hash" IS NOT NULL))
);

-- Tokens: un solo alcance por tipo (regla 9; detalle de emisión en Fase 3).
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_scope_chk" CHECK (
  (("purpose" = 'magic_login') AND ("user_id" IS NOT NULL) AND ("appointment_id" IS NULL) AND ("appointment_version" IS NULL))
  OR (("purpose" = 'sesion') AND ("user_id" IS NOT NULL) AND ("appointment_id" IS NULL))
  OR (("purpose" = 'gestion_turno') AND ("appointment_id" IS NOT NULL) AND ("appointment_version" IS NOT NULL))
);
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_version_chk"
  CHECK ("appointment_version" IS NULL OR "appointment_version" >= 1);

-- Configuración: fila única (id = 1), margen y anticipaciones válidos.
ALTER TABLE "business_settings" ADD CONSTRAINT "business_settings_singleton_chk"
  CHECK ("id" = 1);
ALTER TABLE "business_settings" ADD CONSTRAINT "business_settings_buffer_nonneg_chk"
  CHECK ("buffer_minutes" >= 0);
ALTER TABLE "business_settings" ADD CONSTRAINT "business_settings_leads_chk"
  CHECK (cardinality("reminder_lead_minutes") >= 1);

-- ======================================================================
-- Semilla: configuración única del negocio (1 sucursal — Fase 1, V1)
-- ======================================================================
INSERT INTO "business_settings" ("id", "name", "timezone", "buffer_minutes", "reminder_lead_minutes", "created_at", "updated_at")
VALUES (1, 'Negocio', 'America/Argentina/Buenos_Aires', 0, ARRAY[2880, 120], now(), now());

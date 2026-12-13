-- Fase 4 — Política de cancelación del cliente (24 h, sin pagos en el MVP)
-- El cliente solo cancela/reprograma hasta `cancellation_lead_minutes` antes
-- del turno; dentro de ese plazo lo gestiona recepción y puede registrar un
-- cargo (`late_cancellation_fee_cents`) abonado fuera del sistema.
-- Los pagos quedan fuera del MVP (Fase 1, V7): acá solo se registra el cargo.

ALTER TABLE "business_settings"
  ADD COLUMN "cancellation_lead_minutes" INTEGER NOT NULL DEFAULT 1440;

ALTER TABLE "appointments"
  ADD COLUMN "late_cancellation_fee_cents" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "business_settings" ADD CONSTRAINT "business_settings_cancellation_lead_chk"
  CHECK ("cancellation_lead_minutes" >= 0);

ALTER TABLE "appointments" ADD CONSTRAINT "appointments_late_fee_nonneg_chk"
  CHECK ("late_cancellation_fee_cents" >= 0);

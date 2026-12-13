-- Verificación de la restricción de exclusión y constraints de la Fase 2.
-- Requiere una base con la migración 20261210000000_init aplicada (vacía o no:
-- usa UUIDs fijos de prueba dentro de una transacción con ROLLBACK final).
-- Ejecutar: psql <connection> -v ON_ERROR_STOP=1 -f verificar-fase2.sql
-- Salida esperada: 7 notices "OK n:" y conteo_turnos_vigentes_prof1 = 2.
BEGIN;

INSERT INTO professionals (id, full_name, active, sort_order, created_at, updated_at)
VALUES ('11111111-1111-1111-1111-111111111111', 'Prof Uno', true, 0, now(), now()),
       ('22222222-2222-2222-2222-222222222222', 'Prof Dos', true, 1, now(), now());

INSERT INTO services (id, name, duration_minutes, price_cents, currency, active, created_at, updated_at)
VALUES ('33333333-3333-3333-3333-333333333333', 'Corte', 60, 100000, 'ARS', true, now(), now());

INSERT INTO clients (id, full_name, email, phone, whatsapp_opt_in, created_at, updated_at)
VALUES ('44444444-4444-4444-4444-444444444444', 'Cliente Test', 'cliente@test.local', '1100000000', false, now(), now());

-- Turno A: 13:00–14:00Z con margen posterior de 10 min (ocupado hasta 14:10Z)
INSERT INTO appointments (id, client_id, professional_id, service_id, source, status,
  starts_at, ends_at, duration_minutes, buffer_after_minutes, price_cents, currency, version,
  created_at, updated_at)
VALUES ('55555555-5555-5555-5555-555555555555',
  '44444444-4444-4444-4444-444444444444',
  '11111111-1111-1111-1111-111111111111',
  '33333333-3333-3333-3333-333333333333',
  'staff', 'confirmado',
  '2030-01-01T13:00:00Z', '2030-01-01T14:00:00Z', 60, 10, 100000, 'ARS', 1,
  now(), now());

-- 1) Solapado directo contra A: debe fallar.
DO $$
BEGIN
  INSERT INTO appointments (id, client_id, professional_id, service_id, source, status,
    starts_at, ends_at, duration_minutes, buffer_after_minutes, price_cents, currency, version,
    created_at, updated_at)
  VALUES ('66666666-6666-6666-6666-666666666666',
    '44444444-4444-4444-4444-444444444444',
    '11111111-1111-1111-1111-111111111111',
    '33333333-3333-3333-3333-333333333333',
    'staff', 'pendiente',
    '2030-01-01T13:30:00Z', '2030-01-01T14:30:00Z', 60, 0, 100000, 'ARS', 1,
    now(), now());
  RAISE EXCEPTION 'FALLO: acepto solapado directo';
EXCEPTION WHEN exclusion_violation THEN
  RAISE NOTICE 'OK 1: solapado directo rechazado';
END $$;

-- 2) Empieza dentro del margen posterior de A (14:05 < 14:10): debe fallar.
DO $$
BEGIN
  INSERT INTO appointments (id, client_id, professional_id, service_id, source, status,
    starts_at, ends_at, duration_minutes, buffer_after_minutes, price_cents, currency, version,
    created_at, updated_at)
  VALUES ('77777777-7777-7777-7777-777777777777',
    '44444444-4444-4444-4444-444444444444',
    '11111111-1111-1111-1111-111111111111',
    '33333333-3333-3333-3333-333333333333',
    'staff', 'pendiente',
    '2030-01-01T14:05:00Z', '2030-01-01T15:00:00Z', 55, 0, 100000, 'ARS', 1,
    now(), now());
  RAISE EXCEPTION 'FALLO: acepto turno dentro del margen';
EXCEPTION WHEN exclusion_violation THEN
  RAISE NOTICE 'OK 2: turno dentro del margen rechazado';
END $$;

-- 3) Empieza exactamente al terminar el margen (14:10, intervalo [)): debe entrar.
INSERT INTO appointments (id, client_id, professional_id, service_id, source, status,
  starts_at, ends_at, duration_minutes, buffer_after_minutes, price_cents, currency, version,
  created_at, updated_at)
VALUES ('88888888-8888-8888-8888-888888888888',
  '44444444-4444-4444-4444-444444444444',
  '11111111-1111-1111-1111-111111111111',
  '33333333-3333-3333-3333-333333333333',
  'staff', 'pendiente',
  '2030-01-01T14:10:00Z', '2030-01-01T15:00:00Z', 50, 0, 100000, 'ARS', 1,
  now(), now());
DO $$
BEGIN RAISE NOTICE 'OK 3: turno en el borde del margen aceptado'; END $$;

-- 4) Un CANCELADO solapado con A no bloquea ni es bloqueado: debe entrar.
INSERT INTO appointments (id, client_id, professional_id, service_id, source, status,
  starts_at, ends_at, duration_minutes, buffer_after_minutes, price_cents, currency, version,
  created_at, updated_at)
VALUES ('99999999-9999-9999-9999-999999999999',
  '44444444-4444-4444-4444-444444444444',
  '11111111-1111-1111-1111-111111111111',
  '33333333-3333-3333-3333-333333333333',
  'staff', 'cancelado',
  '2030-01-01T13:15:00Z', '2030-01-01T14:15:00Z', 60, 0, 100000, 'ARS', 1,
  now(), now());
DO $$
BEGIN RAISE NOTICE 'OK 4: cancelado solapado aceptado (ignorado por la restriccion)'; END $$;

-- 5) Otro profesional en el mismo horario: debe entrar (restriccion por profesional).
INSERT INTO appointments (id, client_id, professional_id, service_id, source, status,
  starts_at, ends_at, duration_minutes, buffer_after_minutes, price_cents, currency, version,
  created_at, updated_at)
VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  '44444444-4444-4444-4444-444444444444',
  '22222222-2222-2222-2222-222222222222',
  '33333333-3333-3333-3333-333333333333',
  'staff', 'pendiente',
  '2030-01-01T13:00:00Z', '2030-01-01T14:00:00Z', 60, 0, 100000, 'ARS', 1,
  now(), now());
DO $$
BEGIN RAISE NOTICE 'OK 5: mismo horario con otro profesional aceptado'; END $$;

-- 6) Clave única de recordatorio (turno, versión, canal, anticipación) — regla 4.
INSERT INTO reminders (id, appointment_id, appointment_version, channel, lead_minutes,
  scheduled_for, status, attempts, created_at, updated_at)
VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  '55555555-5555-5555-5555-555555555555', 1, 'email', 2880,
  '2029-12-30T13:00:00Z', 'pendiente', 0, now(), now());

DO $$
BEGIN
  INSERT INTO reminders (id, appointment_id, appointment_version, channel, lead_minutes,
    scheduled_for, status, attempts, created_at, updated_at)
  VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc',
    '55555555-5555-5555-5555-555555555555', 1, 'email', 2880,
    '2029-12-30T13:00:00Z', 'pendiente', 0, now(), now());
  RAISE EXCEPTION 'FALLO: acepto recordatorio duplicado';
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'OK 6: recordatorio duplicado rechazado por clave unica';
END $$;

-- 7) CHECK de rol: un cliente (cuenta implícita) no puede tener contraseña.
DO $$
BEGIN
  INSERT INTO users (id, email, password_hash, role, is_active, client_id, created_at, updated_at)
  VALUES ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'cliente@test.local', 'hash-falso', 'cliente', true,
    '44444444-4444-4444-4444-444444444444', now(), now());
  RAISE EXCEPTION 'FALLO: acepto cliente con password_hash';
EXCEPTION WHEN check_violation THEN
  RAISE NOTICE 'OK 7: cliente con contrasena rechazado por CHECK';
END $$;

SELECT 'conteo_turnos_vigentes_prof1' AS control, count(*) FROM appointments
WHERE professional_id = '11111111-1111-1111-1111-111111111111' AND status <> 'cancelado';

ROLLBACK;

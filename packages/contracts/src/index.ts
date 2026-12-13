import { z } from 'zod';

/** Roles del sistema (regla 1 y Fase 1 §6). Espejo del enum Role en DB. */
export const roleSchema = z.enum([
  'administrador',
  'recepcionista',
  'profesional',
  'cliente',
]);
export type Role = z.infer<typeof roleSchema>;

/**
 * Email normalizado: trim + minúsculas. La unicidad en DB es sobre esta forma,
 * por eso la normalización vive en el contrato y no en cada endpoint.
 */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email()
  .max(320);

export const staffLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});
export type StaffLoginInput = z.infer<typeof staffLoginSchema>;

export const magicLinkRequestSchema = z.object({
  email: emailSchema,
});
export type MagicLinkRequestInput = z.infer<typeof magicLinkRequestSchema>;

export const magicLinkConsumeSchema = z.object({
  token: z.string().min(32).max(512),
});
export type MagicLinkConsumeInput = z.infer<typeof magicLinkConsumeSchema>;

/** Token opaco de un solo uso o de gestión: mínimo de entropía razonable. */
export const opaqueTokenSchema = z.string().min(32).max(512);

/** Respuesta pública de usuario autenticado: nunca incluye password_hash ni tokens. */
export const authenticatedUserSchema = z.object({
  id: z.string(),
  email: emailSchema,
  role: roleSchema,
  clientId: z.string().nullable(),
  professionalId: z.string().nullable(),
});
export type AuthenticatedUser = z.infer<typeof authenticatedUserSchema>;

// ---------------------------------------------------------------------------
// Fase 4 — Turnos, disponibilidad y agenda
// ---------------------------------------------------------------------------

export const weekdaySchema = z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
export type Weekday = z.infer<typeof weekdaySchema>;

export const appointmentStatusSchema = z.enum([
  'pendiente',
  'confirmado',
  'cancelado',
  'completado',
  'ausente',
]);
export type AppointmentStatus = z.infer<typeof appointmentStatusSchema>;

export const appointmentActionSchema = z.enum([
  'confirmar',
  'cancelar',
  'reprogramar',
  'completar',
  'ausente',
]);
export type AppointmentActionInput = z.infer<typeof appointmentActionSchema>;

const uuidSchema = z.string().uuid();
const isoDateTimeSchema = z.string().datetime({ offset: true });

export const localDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD requerido');

export const publicBookingSchema = z.object({
  client: z.object({
    fullName: z.string().trim().min(1).max(160),
    email: emailSchema,
    phone: z.string().trim().min(5).max(40),
  }),
  professionalId: uuidSchema,
  serviceId: uuidSchema,
  vehicleTypeId: uuidSchema.optional(),
  startsAt: isoDateTimeSchema,
});
export type PublicBookingInput = z.infer<typeof publicBookingSchema>;

export const staffBookingSchema = z.object({
  clientId: uuidSchema,
  professionalId: uuidSchema,
  serviceId: uuidSchema,
  vehicleTypeId: uuidSchema.optional(),
  startsAt: isoDateTimeSchema,
  notes: z.string().max(2000).optional(),
});
export type StaffBookingInput = z.infer<typeof staffBookingSchema>;

export const appointmentActionBodySchema = z
  .object({
    action: appointmentActionSchema,
    startsAt: isoDateTimeSchema.optional(),
    reason: z.string().max(500).optional(),
    lateFeeCents: z.number().int().min(0).max(100_000_000).optional(),
    token: opaqueTokenSchema.optional(),
  })
  .refine((v) => v.action !== 'reprogramar' || !!v.startsAt, {
    message: 'reprogramar requiere startsAt',
    path: ['startsAt'],
  });
export type AppointmentActionBody = z.infer<typeof appointmentActionBodySchema>;

export const availabilityQuerySchema = z.object({
  professionalId: uuidSchema,
  serviceId: uuidSchema,
  date: localDateSchema,
});
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

export const agendaQuerySchema = z.object({
  from: isoDateTimeSchema,
  to: isoDateTimeSchema,
  professionalId: uuidSchema.optional(),
  status: appointmentStatusSchema.optional(),
});
export type AgendaQuery = z.infer<typeof agendaQuerySchema>;

export const tokenPreviewSchema = z.object({
  token: opaqueTokenSchema,
});
export type TokenPreviewInput = z.infer<typeof tokenPreviewSchema>;

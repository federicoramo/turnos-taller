import { z } from 'zod';

/** Configuración del worker validada al arrancar. */
export const ENV_CONFIG = Symbol('ENV_CONFIG');

export const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL es obligatoria'),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  REDIS_MAX_RETRIES: z.coerce.number().int().positive().default(3),
  REMINDER_CONCURRENCY: z.coerce.number().int().positive().default(5),
  RECONCILIATION_CRON: z.string().default('0 * * * *'), // cada hora en minuto 0
  RECONCILIATION_LOOKBACK_HOURS: z.coerce.number().int().positive().default(24),
  RECONCILIATION_BATCH_SIZE: z.coerce.number().int().positive().default(200),
});

export type WorkerEnvConfig = z.infer<typeof workerEnvSchema>;

export function parseWorkerEnv(source: NodeJS.ProcessEnv = process.env): WorkerEnvConfig {
  const parsed = workerEnvSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración del worker inválida: ${details}`);
  }
  return parsed.data;
}

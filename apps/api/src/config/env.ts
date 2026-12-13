import { z } from 'zod';

/** Configuración de la API validada al arrancar. Sin secretos hardcodeados. */
export const ENV_CONFIG = Symbol('ENV_CONFIG');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL es obligatoria'),
  WEB_BASE_URL: z.string().url().default('http://localhost:3000'),
  SESSION_COOKIE_NAME: z.string().min(1).default('turnos_session'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(7),
  MAGIC_LINK_TTL_MINUTES: z.coerce.number().int().positive().default(15),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv = process.env): EnvConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración inválida: ${details}`);
  }
  return parsed.data;
}

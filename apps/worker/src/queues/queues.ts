import { Queue, QueueEvents, Worker, Job } from 'bullmq';
import type { Redis } from 'ioredis';

export const QUEUE_NAMES = {
  reminders: 'reminders',
  reconciliation: 'reconciliation',
} as const;

export interface ReminderJobData {
  reminderId: string;
  attempt: number;
}

export interface ReconciliationJobData {
  trigger: 'cron' | 'manual';
}

export function createReminderQueue(redis: Redis): Queue<ReminderJobData> {
  return new Queue<ReminderJobData>(QUEUE_NAMES.reminders, {
    connection: redis,
    defaultJobOptions: {
      removeOnComplete: { age: 24 * 3600, count: 1000 },
      removeOnFail: { age: 7 * 24 * 3600, count: 5000 },
      attempts: 1, // controlamos reintentos nosotros
      backoff: { type: 'fixed', delay: 0 },
    },
  });
}

export function createReconciliationQueue(redis: Redis): Queue<ReconciliationJobData> {
  return new Queue<ReconciliationJobData>(QUEUE_NAMES.reconciliation, {
    connection: redis,
    defaultJobOptions: {
      removeOnComplete: { age: 24 * 3600, count: 100 },
      removeOnFail: { age: 7 * 24 * 3600, count: 500 },
    },
  });
}

export function createReminderWorker(
  redis: Redis,
  processor: (job: Job<ReminderJobData>) => Promise<void>,
  concurrency: number,
): Worker<ReminderJobData> {
  return new Worker<ReminderJobData>(QUEUE_NAMES.reminders, processor, {
    connection: redis,
    concurrency,
    limiter: { max: concurrency, duration: 1000 },
  });
}

export function createReconciliationWorker(
  redis: Redis,
  processor: (job: Job<ReconciliationJobData>) => Promise<void>,
): Worker<ReconciliationJobData> {
  return new Worker<ReconciliationJobData>(QUEUE_NAMES.reconciliation, processor, {
    connection: redis,
    concurrency: 1,
  });
}

export function createQueueEvents(redis: Redis, queueName: string): QueueEvents {
  return new QueueEvents(queueName, { connection: redis });
}

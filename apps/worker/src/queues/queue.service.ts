import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { ENV_CONFIG, type WorkerEnvConfig } from '../config/env';
import {
  createReminderQueue,
  createReconciliationQueue,
  createReminderWorker,
  createReconciliationWorker,
  type ReminderJobData,
  type ReconciliationJobData,
  QUEUE_NAMES,
} from './queues';
import { ReminderProcessor } from '../processors/reminder.processor';
import { ReconciliationProcessor } from '../processors/reconciliation.processor';
import { Worker, Job } from 'bullmq';

@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private redis!: Redis;
  public reminderQueue!: ReturnType<typeof createReminderQueue>;
  public reconciliationQueue!: ReturnType<typeof createReconciliationQueue>;
  private reminderWorker!: ReturnType<typeof createReminderWorker>;
  private reconciliationWorker!: ReturnType<typeof createReconciliationWorker>;

  constructor(
    @Inject(ENV_CONFIG) private readonly env: WorkerEnvConfig,
    private readonly reminderProcessor: ReminderProcessor,
    private readonly reconciliationProcessor: ReconciliationProcessor,
  ) {}

  async onModuleInit(): Promise<void> {
    this.redis = new Redis(this.env.REDIS_URL, {
      maxRetriesPerRequest: this.env.REDIS_MAX_RETRIES,
      enableReadyCheck: true,
      lazyConnect: false,
    });
    this.redis.on('error', (err) => this.logger.error('Redis error', err));

    this.reminderQueue = createReminderQueue(this.redis);
    this.reconciliationQueue = createReconciliationQueue(this.redis);

    this.reminderWorker = createReminderWorker(
      this.redis,
      (job) => this.reminderProcessor.process(job),
      this.env.REMINDER_CONCURRENCY,
    );
    this.reminderWorker.on('failed', (job: Job<ReminderJobData> | undefined, err: Error) => {
      this.logger.error(`Reminder job ${job?.id} failed`, err);
    });

    this.reconciliationWorker = createReconciliationWorker(
      this.redis,
      (job: Job<ReconciliationJobData>) => this.reconciliationProcessor.process(job),
    );
    this.reconciliationWorker.on('failed', (job: Job<ReconciliationJobData> | undefined, err: Error) => {
      this.logger.error(`Reconciliation job ${job?.id} failed`, err);
    });

    // Programa la reconciliación periódica
    const schedule = this.parseCron(this.env.RECONCILIATION_CRON);
    if (schedule) {
      this.scheduleNext(schedule);
    } else {
      this.logger.warn(`Cron inválido RECONCILIATION_CRON="${this.env.RECONCILIATION_CRON}"; sin programación automática`);
    }

    this.logger.log('Worker colas y workers inicializados');
  }

  private parseCron(expr: string): { minute: number; hour: number } | null {
    const parts = expr.trim().split(/\s+/);
    if (parts.length !== 5) return null;
    const minute = parts[0] === '*' ? null : Number(parts[0]);
    const hour = parts[1] === '*' ? null : Number(parts[1]);
    if (minute === null || hour === null || !Number.isInteger(minute) || !Number.isInteger(hour)) return null;
    if (minute < 0 || minute > 59 || hour < 0 || hour > 23) return null;
    return { minute, hour };
  }

  private scheduleNext(schedule: { minute: number; hour: number }): void {
    const now = new Date();
    const next = new Date(now);
    next.setMinutes(schedule.minute, 0, 0);
    next.setHours(schedule.hour);
    if (next <= now) next.setDate(next.getDate() + 1);
    const ms = next.getTime() - now.getTime();
    setTimeout(() => {
      this.enqueueReconciliation().catch((err) => this.logger.error('Reconciliation enqueue failed', err));
      this.scheduleNext(schedule);
    }, ms);
    this.logger.log(`Próxima reconciliación en ${Math.round(ms / 60000)} min (${next.toISOString()})`);
  }

  async enqueueReminder(reminderId: string): Promise<void> {
    await this.reminderQueue.add('send', { reminderId, attempt: 1 }, { jobId: `rem-${reminderId}-1` });
  }

  async enqueueReconciliation(trigger: 'cron' | 'manual' = 'cron'): Promise<void> {
    await this.reconciliationQueue.add('run', { trigger }, { jobId: `rec-${Date.now()}` });
  }

  async onModuleDestroy(): Promise<void> {
    await this.reminderWorker?.close();
    await this.reconciliationWorker?.close();
    await this.reminderQueue?.close();
    await this.reconciliationQueue?.close();
    await this.redis?.quit();
    this.logger.log('Worker colas cerradas');
  }
}

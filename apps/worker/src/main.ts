import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';
import { parseWorkerEnv } from './config/env';

async function bootstrap(): Promise<void> {
  const env = parseWorkerEnv();
  const app = await NestFactory.createApplicationContext(WorkerModule);
  // El worker vive mientras el proceso; las colas y workers se inician en onModuleInit
  // En producción, usar un process manager (PM2, systemd, Docker restart policy)
  const shutdown = async (signal: string) => {
    console.log(`${signal} recibido, cerrando worker...`);
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void bootstrap();

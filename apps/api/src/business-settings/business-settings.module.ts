import { Module } from '@nestjs/common';
import { BusinessSettingsController } from './business-settings.controller';
import { BusinessSettingsService } from './business-settings.service';
import { PrismaService } from '../prisma/prisma.service';

@Module({
  controllers: [BusinessSettingsController],
  providers: [BusinessSettingsService, PrismaService],
  exports: [BusinessSettingsService],
})
export class BusinessSettingsModule {}
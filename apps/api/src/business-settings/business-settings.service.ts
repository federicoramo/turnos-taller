import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BusinessSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async find() {
    return this.prisma.businessSettings.findUnique({ where: { id: 1 } });
  }

  async update(data: {
    name?: string;
    timezone?: string;
    bufferMinutes?: number;
    cancellationLeadMinutes?: number;
    reminderLeadMinutes?: number[];
  }) {
    return this.prisma.businessSettings.update({
      where: { id: 1 },
      data,
    });
  }
}
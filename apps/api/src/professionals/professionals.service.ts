import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ProfessionalsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(active?: boolean) {
    return this.prisma.professional.findMany({
      where: active !== undefined ? { active } : undefined,
      orderBy: { sortOrder: 'asc' },
      include: { services: { include: { service: true } } },
    });
  }

  async create(data: {
    fullName: string;
    email?: string;
    phone?: string;
    active?: boolean;
    sortOrder?: number;
    notes?: string;
    serviceIds?: string[];
  }) {
    const { serviceIds, ...rest } = data;
    return this.prisma.professional.create({
      data: {
        ...rest,
        active: data.active ?? true,
        sortOrder: data.sortOrder ?? 0,
        services: serviceIds?.length
          ? { create: serviceIds.map((serviceId) => ({ serviceId })) }
          : undefined,
      },
      include: { services: { include: { service: true } } },
    });
  }

  async update(
    id: string,
    data: {
      fullName?: string;
      email?: string;
      phone?: string;
      active?: boolean;
      sortOrder?: number;
      notes?: string;
      serviceIds?: string[];
    },
  ) {
    const { serviceIds, ...rest } = data;
    await this.prisma.professional.update({ where: { id }, data: rest });

    if (serviceIds !== undefined) {
      await this.prisma.professionalService.deleteMany({
        where: { professionalId: id },
      });
      if (serviceIds.length) {
        await this.prisma.professionalService.createMany({
          data: serviceIds.map((serviceId) => ({
            professionalId: id,
            serviceId,
          })),
        });
      }
    }

    return this.prisma.professional.findUnique({
      where: { id },
      include: { services: { include: { service: true } } },
    });
  }

  async delete(id: string) {
    return this.prisma.professional.delete({ where: { id } });
  }

  async getAvailability(professionalId: string) {
    return this.prisma.weeklyAvailability.findMany({
      where: { professionalId },
      orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
    });
  }

  async setAvailability(data: {
    professionalId: string;
    weekday: 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';
    startMinute: number;
    endMinute: number;
  }) {
    return this.prisma.weeklyAvailability.upsert({
      where: {
        professionalId_weekday_startMinute: {
          professionalId: data.professionalId,
          weekday: data.weekday,
          startMinute: data.startMinute,
        },
      },
      create: data,
      update: { endMinute: data.endMinute },
    });
  }
}
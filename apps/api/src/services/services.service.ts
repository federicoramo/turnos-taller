import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ServicesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(active?: boolean) {
    return this.prisma.service.findMany({
      where: active !== undefined ? { active } : undefined,
      orderBy: { name: 'asc' },
      include: { professionals: { include: { professional: true } } },
    });
  }

  async create(data: {
    name: string;
    description?: string;
    durationMinutes: number;
    priceCents: number;
    currency?: string;
  }) {
    return this.prisma.service.create({
      data: { ...data, currency: data.currency ?? 'ARS' },
    });
  }

  async update(
    id: string,
    data: {
      name?: string;
      description?: string;
      durationMinutes?: number;
      priceCents?: number;
      currency?: string;
      active?: boolean;
    },
  ) {
    return this.prisma.service.update({ where: { id }, data });
  }

  async delete(id: string) {
    return this.prisma.service.delete({ where: { id } });
  }
}
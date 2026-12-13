import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class TimeBlocksService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    professionalId?: string,
    from?: string,
    to?: string,
  ) {
    const where: Record<string, unknown> = {};
    if (professionalId) where.professionalId = professionalId;
    if (from || to) {
      where.startsAt = {};
      const startsAtFilter = where.startsAt as Record<string, Date>;
      if (from) startsAtFilter.gte = new Date(from);
      if (to) startsAtFilter.lte = new Date(to);
    }
    return this.prisma.timeBlock.findMany({
      where,
      orderBy: { startsAt: 'asc' },
      include: { professional: true },
    });
  }

  async create(data: {
    professionalId: string;
    startsAt: string;
    endsAt: string;
    reason?: string;
    createdByUserId: string;
  }) {
    return this.prisma.timeBlock.create({
      data: {
        ...data,
        startsAt: new Date(data.startsAt),
        endsAt: new Date(data.endsAt),
      },
      include: { professional: true },
    });
  }

  async delete(id: string) {
    return this.prisma.timeBlock.delete({ where: { id } });
  }
}
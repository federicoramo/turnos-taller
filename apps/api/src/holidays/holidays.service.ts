import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class HolidaysService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    return this.prisma.holiday.findMany({ orderBy: { date: 'asc' } });
  }

  async create(data: { date: string; name: string }) {
    return this.prisma.holiday.create({ data });
  }

  async delete(id: string) {
    return this.prisma.holiday.delete({ where: { id } });
  }
}
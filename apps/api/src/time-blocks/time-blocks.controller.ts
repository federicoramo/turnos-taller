import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { SessionGuard } from '../auth/session.guard';
import { CurrentUser } from '../auth/current-user.decorator';

@ApiTags('time-blocks')
@ApiBearerAuth()
@Controller('time-blocks')
@UseGuards(SessionGuard, RolesGuard)
export class TimeBlocksController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles('administrador', 'recepcionista', 'profesional')
  @ApiOperation({ summary: 'Listar bloqueos de agenda' })
  async findAll(
    @Query('professionalId') professionalId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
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

  @Post()
  @Roles('administrador', 'recepcionista')
  @ApiOperation({ summary: 'Crear bloqueo de agenda' })
  async create(
    @Body() data: {
      professionalId: string;
      startsAt: string;
      endsAt: string;
      reason?: string;
    },
    @CurrentUser() user: { id: string },
  ) {
    return this.prisma.timeBlock.create({
      data: {
        ...data,
        startsAt: new Date(data.startsAt),
        endsAt: new Date(data.endsAt),
        createdByUserId: user.id,
      },
      include: { professional: true },
    });
  }

  @Delete(':id')
  @Roles('administrador', 'recepcionista')
  @ApiOperation({ summary: 'Eliminar bloqueo de agenda' })
  async delete(@Param('id') id: string) {
    return this.prisma.timeBlock.delete({ where: { id } });
  }
}